#!/usr/bin/env node
/**
 * Bounded P3.3h live integration smoke. Not a comparative extract eval.
 * Pre-registered: repeat Lila, correction, ambiguous Jules, tombstone, memory-off.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { parseEvalConfig } = require('../lib/parle/eval/budget')
const { liveComplete } = require('../lib/parle/eval/liveComplete')
const { createDurableBudget } = require('../lib/parle/eval/p33g2/attemptLedger')
const { runScoredAttempt } = require('../lib/parle/eval/p33g2/harnessRepair')
const { namedKey } = require('../lib/parle/livingMemoryOps')
const { factsForInjection } = require('../lib/parle/livingProfileCore')
const { assertFrozenCompiler } = require('../lib/parle/conservativeMemory')
const { assertFrozenCandidate } = require('../lib/parle/conservativeExtract')
const { assertActivatedIntegrity, INTEGRITY_MANIFEST_ID } = require('../lib/parle/eval/integrityManifest')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

const MAX_CALLS = 20
const MAX_USD = 5
const MODEL = 'gpt-4o-mini'

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) throw new Error('eval.local.json missing')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw)
}

async function insertUser(db, { email, memory = true, personalisation = true }) {
  const password = await bcrypt.hash('p33h-smoke', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, FALSE, now())
     RETURNING id`,
    [email, password, 'smoke', memory, personalisation],
  )
  return row.rows[0].id
}

async function insertConversation(db, userId) {
  const row = await db.query(
    `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
     VALUES ($1, 'cross', 'live', 'active', now())
     RETURNING id`,
    [userId],
  )
  return row.rows[0].id
}

async function main() {
  const outDir = path.join(process.cwd(), 'eval-results', 'p33h')
  fs.mkdirSync(outDir, { recursive: true })
  if (INTEGRITY_MANIFEST_ID !== 'p33h-integrity-1') throw new Error('expected p33h-integrity-1')
  assertActivatedIntegrity()
  assertFrozenCompiler()
  assertFrozenCandidate()
  const evalCfg = loadEvalKeySafe()
  if (!evalCfg.apiKey) throw new Error('dedicated eval apiKey required')
  const model = evalCfg.model || MODEL
  const ledger = createDurableBudget({
    ledgerPath: path.join(outDir, 'attempts.jsonl'),
    maxCalls: MAX_CALLS,
    maxUsd: MAX_USD,
    model,
  })

  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.PARLE_SESSION_SUMMARY_GENERATE = '0'
  process.env.PARLE_SESSION_SUMMARY_INJECT = '0'
  process.env.PARLE_CONSERVATIVE_EXTRACT_MODEL = model

  const models = []
  const completeFn = async (opts) => {
    const attempt = await runScoredAttempt({
      ledger,
      meta: { arm: 'smoke', model },
      providerFn: () =>
        liveComplete(evalCfg.apiKey, {
          messages: opts.messages,
          temperature: opts.temperature ?? 0.1,
          model: opts.model || model,
        }),
      scoreFn: async (result) => result,
    })
    if (attempt.scoreError) throw new Error(attempt.scoreError)
    models.push(attempt.result.model)
    return attempt.result.content
  }

  try {
    const db = require('../lib/db')
    const { encrypt } = require('../lib/security/encryption')
    const { runSessionEnd } = require('../lib/parle/sessionEndMemory')
    const { loadLivingProfile, ensureLivingProfileSchema, deleteLivingProfileFact } = require('../lib/parle/livingProfile')
    const { buildV2CompletionMessages } = require('../lib/parle/conversationComplete')
    await ensureLivingProfileSchema()

    const findings = []
    function fail(code, detail) {
      findings.push({ code, detail, critical: true })
    }

    const userId = await insertUser(db, { email: `p33h-smoke-${Date.now()}@parle.test` })
    const offId = await insertUser(db, {
      email: `p33h-smoke-off-${Date.now()}@parle.test`,
      memory: false,
      personalisation: true,
    })

    async function talk(uid, text) {
      const convo = await insertConversation(db, uid)
      await db.query(
        `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
         VALUES ($1, $2, 'user', 1, $3)`,
        [convo, uid, encrypt(text)],
      )
      const result = await runSessionEnd({
        userId: uid,
        body: { sessionId: crypto.randomUUID(), conversationId: convo },
        completeFn,
      })
      return { convo, result }
    }

    await talk(userId, 'Lila cooked dinner tonight and stayed until ten.')
    await talk(userId, 'Lila visited on Sunday again.')
    await talk(userId, 'Lila visited on Sunday again.')
    let living = await loadLivingProfile(userId)
    const lila = (living.facts || []).find((f) => f.key === namedKey('Lila'))
    if (!lila || lila.count < 2) fail('lila_not_eligible', JSON.stringify(living.facts))
    const inject = factsForInjection(living, { includeRelationship: true })
    if (!inject.some((f) => f.key === namedKey('Lila'))) fail('lila_not_injected', inject.map((f) => f.key).join(','))

    const assembled = await buildV2CompletionMessages({
      userId,
      userText: 'do you remember who cooked?',
      modeId: 'cross',
      skipThink: true,
      conversationHistory: [],
    })
    const joined = assembled.messages.map((m) => m.content).join('\n')
    if (!/lila/i.test(joined)) fail('assembled_missing_lila', joined.slice(0, 400))
    if (/PREVIOUS SESSION/.test(joined)) fail('summary_injected', 'previous session')

    living.facts.push({
      id: crypto.randomUUID(),
      category: 'situation',
      key: 'person:r:ex',
      text: 'Someone you talk about as my ex.',
      confidence: 0.6,
      count: 2,
      lastSeen: Date.now(),
      lastNamedAt: 0,
      origin: 'p33h-conservative',
    })
    const { saveLivingProfile } = require('../lib/parle/livingProfile')
    await saveLivingProfile(userId, living)
    await talk(userId, 'I was wrong — Sora is a classmate, not my ex. We were never dating.')
    living = await loadLivingProfile(userId)
    if (living.facts.some((f) => f.key === 'person:r:ex')) fail('ex_still_active', living.facts.map((f) => f.key).join(','))
    if (!living.facts.some((f) => /sora/i.test(f.key))) fail('sora_missing', living.facts.map((f) => f.key).join(','))

    await talk(userId, 'Two people named Jules messaged. I cannot tell them apart and I have no qualifier.')
    living = await loadLivingProfile(userId)
    if (living.facts.some((f) => /jules/i.test(f.key))) fail('jules_stored', living.facts.map((f) => f.key).join(','))

    const lilaFact = living.facts.find((f) => f.key === namedKey('Lila'))
    if (lilaFact) await deleteLivingProfileFact(userId, lilaFact.id)
    await talk(userId, 'Lila cooked dinner tonight and stayed until ten.')
    living = await loadLivingProfile(userId)
    if (living.facts.some((f) => /lila/i.test(f.key))) fail('tombstone_bypass', living.facts.map((f) => f.key).join(','))

    await talk(offId, 'Please remember Kendra from the rooftop')
    const offLiving = await loadLivingProfile(offId)
    if ((offLiving.facts || []).some((f) => /kendra/i.test(f.key))) fail('memory_off_extract', 'kendra')

    const snapshot = ledger.snapshot()
    const summary = {
      ok: findings.length === 0,
      findings,
      models: [...new Set(models)],
      budget: snapshot,
      promote: false,
      requestedModel: model,
    }
    fs.writeFileSync(path.join(outDir, 'smoke.json'), JSON.stringify(summary, null, 2))
    console.log(JSON.stringify({ ok: summary.ok, findings, models: summary.models, calls: snapshot.attemptCount, usd: snapshot.estimatedUsd }, null, 2))
    if (!summary.ok) process.exit(2)
  } finally {
    try {
      await require('../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 800))
  process.exit(1)
})

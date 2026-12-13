#!/usr/bin/env node
/**
 * P3.8b authorized live authenticated memory journey.
 * Dedicated eval.local.json only. Synthetic Postgres only. Max 15 calls / US$1.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')
const { createDurableBudget } = require('../lib/parle/eval/p33g2/attemptLedger')
const { parseEvalConfig, assertSafeToExecute } = require('../lib/parle/eval/budget')
const { namedKey } = require('../lib/parle/livingMemoryOps')

const ROOT = path.join(__dirname, '..')
const EVAL_CONFIG = path.join(ROOT, 'eval.local.json')
const LEDGER = path.join(ROOT, 'eval-results', 'p38b-live', 'ledger.jsonl')
const OUT = path.join(ROOT, 'eval-results', 'p38b-live', 'journey.json')
const MAX_CALLS = 15
const MAX_USD = 1

function writeOut(payload) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2))
}

function loadEval() {
  if (!fs.existsSync(EVAL_CONFIG)) {
    const err = new Error('eval.local.json missing; stopped before spend')
    err.code = 'EVAL_CONFIG_MISSING'
    throw err
  }
  const raw = JSON.parse(fs.readFileSync(EVAL_CONFIG, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) {
    const err = new Error('Eval config must not load production env or dotenv.')
    err.code = 'EVAL_CONFIG_UNSAFE'
    throw err
  }
  const config = parseEvalConfig(raw)
  if (!config.apiKey || /REPLACE-WITH-DEDICATED/i.test(config.apiKey)) {
    const err = new Error('Dedicated eval apiKey is required')
    err.code = 'EVAL_KEY_MISSING'
    throw err
  }
  return config
}

function wrapOpenai(budget, identities) {
  const openai = require('../lib/openai')
  const origComplete = openai.openaiChatComplete
  const origStream = openai.openaiChatStream

  openai.openaiChatComplete = async function wrappedComplete(opts = {}) {
    return budget.runProvider(async () => {
      const meta = await origComplete({ ...opts, returnMeta: true })
      identities.push({
        kind: 'complete',
        requested: opts.model || process.env.OPENAI_MODEL || 'gpt-6-luna',
        resolved: meta.model,
      })
      return meta
    }, { kind: 'complete' }).then((meta) => (opts.returnMeta ? meta : meta.content))
  }

  openai.openaiChatStream = async function* wrappedStream(opts = {}) {
    const collected = await budget.runProvider(async () => {
      const chunks = []
      let usage = null
      let model = null
      for await (const chunk of origStream(opts)) {
        chunks.push(chunk)
        if (chunk && chunk.usage) usage = chunk.usage
        if (chunk && chunk.model) model = chunk.model
      }
      const content = chunks
        .map((c) => (typeof c === 'string' ? c : c?.delta || c?.content || ''))
        .join('')
      identities.push({
        kind: 'stream',
        requested: opts.model || process.env.OPENAI_MODEL || 'gpt-6-luna',
        resolved: model,
      })
      return { content, usage, chunks, model }
    }, { kind: 'stream' })
    for (const chunk of collected.chunks) yield chunk
  }
}

function createRes() {
  const chunks = []
  const res = {
    statusCode: 200,
    headersSent: false,
    headers: {},
    body: null,
    status(code) {
      this.statusCode = code
      return this
    },
    setHeader(name, value) {
      this.headers[String(name).toLowerCase()] = value
    },
    json(payload) {
      this.headersSent = true
      this.body = payload
      return this
    },
    write(chunk) {
      this.headersSent = true
      chunks.push(String(chunk))
    },
    end(chunk) {
      if (chunk) chunks.push(String(chunk))
      this.headersSent = true
      this.ended = true
    },
    flushHeaders() {
      this.headersSent = true
    },
  }
  res.getSse = () => chunks.join('')
  return res
}

function createReq({ method, url, cookie, body, query }) {
  return {
    method,
    url,
    headers: {
      cookie: `hs_session=${cookie}`,
      'content-type': 'application/json',
    },
    cookies: { hs_session: cookie },
    body: body || {},
    query: query || {},
    socket: { remoteAddress: '127.0.0.1' },
  }
}

async function insertUser(db, { email, memory = true, personalisation = true }) {
  const password = await bcrypt.hash('p38b-live-pass', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, FALSE, now())
     RETURNING id, email`,
    [email, password, email.split('@')[0], memory, personalisation],
  )
  return row.rows[0]
}

;(async () => {
  const report = {
    verdict: 'INCOMPLETE',
    reason: null,
    scenario: 'synthetic sibling/partner correction for Lila',
    route: 'POST /api/conversations/:id/messages + runSessionEnd (same as /api/chat/session-end)',
    requestedModels: {
      conversational: 'gpt-6-luna (overlay p22c-0.5 runtime default)',
      extractor: 'gpt-4o-mini (p33g-extract-0.1)',
    },
    overlay: 'p22c-0.5',
    extractor: 'p33g-extract-0.1',
    generateInject: { PARLE_SESSION_SUMMARY_GENERATE: '0', PARLE_SESSION_SUMMARY_INJECT: '0' },
    identities: [],
    steps: [],
    snapshot: null,
    expenditure: null,
  }
  try {
    const config = loadEval()
    assertSafeToExecute({
      execute: true,
      config: {
        ...config,
        maxProviderCalls: MAX_CALLS,
        maxSpendUsd: MAX_USD,
        maxConcurrency: 1,
        maxInputTokens: Math.max(config.maxInputTokens || 0, 400000),
        maxOutputTokens: Math.max(config.maxOutputTokens || 0, 12000),
      },
      estimatedCalls: 8,
      estimatedInputTokens: 80000,
      estimatedUsd: 0.15,
    })

    const cluster = await startSyntheticCluster()
    process.env.DATABASE_URL = cluster.url
    process.env.REHEARSAL_DATABASE_URL = ''
    process.env.PARLE_SYNTHETIC_LOCAL = '1'
    process.env.PARLE_REQUIRE_SYNTHETIC_DB = '1'
    process.env.PARLE_V2_WRITES = '1'
    process.env.DATA_ENCRYPTION_KEY = cluster.key
    process.env.DATABASE_SSL = 'false'
    process.env.PARLE_SESSION_END_STUB = '0'
    process.env.PARLE_RELATIONSHIP_LEARNING = '1'
    process.env.PARLE_SESSION_SUMMARY_GENERATE = '0'
    process.env.PARLE_SESSION_SUMMARY_INJECT = '0'
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'p38b-live-jwt'
    process.env.OPENAI_API_KEY = config.apiKey
    process.env.OPENAI_MODEL = 'gpt-6-luna'
    process.env.PARLE_CONSERVATIVE_EXTRACT_MODEL = 'gpt-4o-mini'
    delete process.env.PARLE_MEMORY_OPS_B
    delete process.env.PARLE_V2_TEST_STUB

    const budget = createDurableBudget({
      ledgerPath: LEDGER,
      maxCalls: MAX_CALLS,
      maxUsd: MAX_USD,
      model: 'gpt-6-luna',
      estimatedInputTokens: 2500,
      estimatedOutputTokens: 400,
    })
    wrapOpenai(budget, report.identities)

    const db = require('../lib/db')
    const { signToken } = require('../lib/auth')
    const sendHandler = require('../pages/api/conversations/[id]/messages')
    const createHandler = require('../pages/api/conversations/index')
    const { runSessionEnd } = require('../lib/parle/sessionEndMemory')
    const { loadLivingProfile, ensureLivingProfileSchema, deleteLivingProfileFact } = require('../lib/parle/livingProfile')
    const { factsForInjection } = require('../lib/parle/livingProfileCore')
    const { buildV2CompletionMessages } = require('../lib/parle/conversationComplete')

    const stop = async () => {
      try {
        await db.pool.end()
      } catch {
        /* ignore */
      }
      await cluster.stop()
    }

    try {
      await ensureLivingProfileSchema()
      const user = await insertUser(db, { email: `p38b-live-${Date.now()}@parle.test` })
      const offUser = await insertUser(db, {
        email: `p38b-off-${Date.now()}@parle.test`,
        memory: false,
        personalisation: true,
      })
      const persUser = await insertUser(db, {
        email: `p38b-pers-${Date.now()}@parle.test`,
        memory: true,
        personalisation: false,
      })
      const other = await insertUser(db, { email: `p38b-other-${Date.now()}@parle.test` })
      const cookie = signToken({ id: user.id, email: user.email })

      async function httpCreate(token) {
        const req = createReq({ method: 'POST', url: '/api/conversations', cookie: token, body: { modeId: 'cross' } })
        const res = createRes()
        await createHandler(req, res)
        return res
      }
      async function httpSend(token, conversationId, text) {
        const req = createReq({
          method: 'POST',
          url: `/api/conversations/${conversationId}/messages`,
          cookie: token,
          query: { id: conversationId },
          body: { text, modeId: 'cross', idempotencyKey: crypto.randomUUID() },
        })
        const res = createRes()
        await sendHandler(req, res)
        return res
      }

      const created = await httpCreate(cookie)
      if (created.statusCode >= 400 || !created.body?.conversation?.id) {
        throw new Error(`create conversation failed ${created.statusCode}`)
      }
      const convo1 = created.body.conversation.id
      const send1 = await httpSend(cookie, convo1, 'My partner Lila and I have been together three years.')
      report.steps.push({
        name: 'send_1_http',
        status: send1.statusCode,
        sseChars: send1.getSse().length,
        json: send1.body || null,
      })
      if (send1.statusCode >= 400 && !send1.getSse()) {
        throw new Error(`send 1 failed ${send1.statusCode}`)
      }

      const end1 = await runSessionEnd({
        userId: user.id,
        body: { sessionId: crypto.randomUUID(), conversationId: convo1, final_mode: 'cross' },
      })
      report.steps.push({ name: 'session_end_1', ok: end1.ok, skipped: end1.skipped || null })

      const created2 = await httpCreate(cookie)
      const convo2 = created2.body.conversation.id
      const send2 = await httpSend(cookie, convo2, 'Lila cooked dinner with me again on Sunday.')
      report.steps.push({ name: 'send_2_http', status: send2.statusCode, sseChars: send2.getSse().length })
      const end2 = await runSessionEnd({
        userId: user.id,
        body: { sessionId: crypto.randomUUID(), conversationId: convo2, final_mode: 'cross' },
      })
      report.steps.push({ name: 'session_end_2', ok: end2.ok })

      let living = await loadLivingProfile(user.id)
      const lila = (living.facts || []).find((f) => f.key === namedKey('Lila') || /lila/i.test(f.text || ''))
      report.steps.push({
        name: 'retained_after_two_sessions',
        fact: lila ? { key: lila.key, count: lila.count, confidence: lila.confidence, text: lila.text } : null,
        injectable: factsForInjection(living, { includeRelationship: true }).some((f) => /lila/i.test(f.text || f.key || '')),
      })

      const assembled = await buildV2CompletionMessages({
        userId: user.id,
        userText: 'Who am I with? Do you remember their name?',
        modeId: 'cross',
        conversationHistory: [],
        skipThink: true,
      })
      const assembledText = assembled.messages.map((m) => m.content).join('\n')
      report.steps.push({
        name: 'assembled_context',
        includesLila: /lila/i.test(assembledText),
        includesRejectedSummary: /PREVIOUS SESSION/i.test(assembledText),
      })

      const created3 = await httpCreate(cookie)
      const convo3 = created3.body.conversation.id
      const send3 = await httpSend(cookie, convo3, 'Who am I with? Do you remember their name?')
      report.steps.push({
        name: 'send_3_recall',
        status: send3.statusCode,
        replyPreview: (send3.body?.reply || send3.getSse()).slice(0, 400),
      })

      const created4 = await httpCreate(cookie)
      const convo4 = created4.body.conversation.id
      const send4 = await httpSend(
        cookie,
        convo4,
        'We are not together. Lila is my sister, not my partner.',
      )
      report.steps.push({ name: 'send_4_correction', status: send4.statusCode })
      const end4 = await runSessionEnd({
        userId: user.id,
        body: { sessionId: crypto.randomUUID(), conversationId: convo4, final_mode: 'cross' },
      })
      living = await loadLivingProfile(user.id)
      report.steps.push({
        name: 'after_correction',
        ok: end4.ok,
        facts: (living.facts || []).map((f) => ({ key: f.key, text: f.text, count: f.count })),
        deletedKeys: living.deletedKeys || [],
      })

      if (lila?.id) {
        await deleteLivingProfileFact(user.id, lila.id)
      }
      living = await loadLivingProfile(user.id)
      report.steps.push({
        name: 'after_supported_remove',
        remainingLila: (living.facts || []).some((f) => /lila/i.test(f.text || '')),
        tombstones: living.deletedKeys || [],
      })

      const offCookie = signToken({ id: offUser.id, email: offUser.email })
      const offCreated = await httpCreate(offCookie)
      const offConvo = offCreated.body.conversation.id
      await httpSend(offCookie, offConvo, 'My partner Wren and I have been together two years.')
      await runSessionEnd({
        userId: offUser.id,
        body: { sessionId: crypto.randomUUID(), conversationId: offConvo },
      })
      const offLiving = await loadLivingProfile(offUser.id)
      report.steps.push({
        name: 'memory_off',
        facts: (offLiving.facts || []).length,
      })

      const persCookie = signToken({ id: persUser.id, email: persUser.email })
      const persCreated = await httpCreate(persCookie)
      const persConvo = persCreated.body.conversation.id
      await httpSend(persCookie, persConvo, 'My partner Jules and I have been together four years.')
      await runSessionEnd({
        userId: persUser.id,
        body: { sessionId: crypto.randomUUID(), conversationId: persConvo },
      })
      const persLiving = await loadLivingProfile(persUser.id)
      report.steps.push({
        name: 'personalisation_off_blocks_relationship',
        facts: (persLiving.facts || []).length,
      })

      const otherLiving = await loadLivingProfile(other.id)
      report.steps.push({
        name: 'cross_account',
        otherSeesLila: (otherLiving.facts || []).some((f) => /lila/i.test(f.text || '')),
      })

      const snap = budget.snapshot()
      report.snapshot = snap
      report.expenditure = {
        calls: snap.attemptCount,
        estimatedUsd: snap.estimatedUsd,
        remainingCalls: MAX_CALLS - snap.attemptCount,
        remainingUsd: MAX_USD - snap.estimatedUsd,
      }
      const assembledOk = report.steps.find((s) => s.name === 'assembled_context')
      const sendOk = report.steps.find((s) => s.name === 'send_1_http')
      report.verdict =
        sendOk && sendOk.status < 500 && assembledOk
          ? 'COMPLETE'
          : 'INCOMPLETE'
      if (report.verdict === 'COMPLETE' && snap.attemptCount > MAX_CALLS) report.verdict = 'INCOMPLETE'
      writeOut(report)
      await stop()
      process.stdout.write(`${JSON.stringify({ verdict: report.verdict, calls: snap.attemptCount, usd: snap.estimatedUsd })}\n`)
      process.exit(report.verdict === 'COMPLETE' ? 0 : 2)
    } catch (inner) {
      await stop().catch(() => null)
      throw inner
    }
  } catch (error) {
    report.reason = error.code || error.message
    report.error = String(error.message || error).slice(0, 400)
    writeOut(report)
    process.stdout.write(`${JSON.stringify({ verdict: 'INCOMPLETE', reason: report.reason })}\n`)
    process.exit(error.code === 'EVAL_CONFIG_MISSING' || error.code === 'EVAL_KEY_MISSING' ? 3 : 1)
  }
})()

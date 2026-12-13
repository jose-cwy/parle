#!/usr/bin/env node
/**
 * P3.8b continuation: eligible injection + recall. Continues the durable ledger.
 * Does not reset budget. Handler-host uses the Next route modules in-process.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')
const { createDurableBudget } = require('../lib/parle/eval/p33g2/attemptLedger')
const { parseEvalConfig, assertSafeToExecute } = require('../lib/parle/eval/budget')
const { namedKey } = require('../lib/parle/livingMemoryOps')
const { factsForInjection } = require('../lib/parle/livingProfileCore')

const ROOT = path.join(__dirname, '..')
const EVAL_CONFIG = path.join(ROOT, 'eval.local.json')
const LEDGER = path.join(ROOT, 'eval-results', 'p38b-live', 'ledger.jsonl')
const OUT = path.join(ROOT, 'eval-results', 'p38b-live', 'eligible-recall.json')
const MAX_CALLS = 15
const MAX_USD = 1

function writeOut(payload) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2))
}

function loadEval() {
  const raw = JSON.parse(fs.readFileSync(EVAL_CONFIG, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('EVAL_CONFIG_UNSAFE')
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
        requested: opts.model || 'gpt-4o-mini',
        resolved: meta.model,
      })
      return meta
    }, { kind: 'complete' }).then((meta) => (opts.returnMeta ? meta : meta.content))
  }
  openai.openaiChatStream = async function* wrappedStream(opts = {}) {
    const collected = await budget.runProvider(async () => {
      const chunks = []
      for await (const chunk of origStream(opts)) chunks.push(chunk)
      const last = chunks[chunks.length - 1] || {}
      identities.push({
        kind: 'stream',
        requested: opts.model || 'gpt-6-luna',
        resolved: last.model || 'gpt-6-luna',
      })
      return {
        content: chunks.map((c) => (typeof c === 'string' ? c : c?.delta || '')).join(''),
        usage: last.usage || null,
        chunks,
      }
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
    headers: { cookie: `hs_session=${cookie}`, 'content-type': 'application/json' },
    cookies: { hs_session: cookie },
    body: body || {},
    query: query || {},
    socket: { remoteAddress: '127.0.0.1' },
  }
}

;(async () => {
  const report = {
    routeKinds: {
      send: 'in-process Next pages/api/conversations/[id]/messages.js handler',
      create: 'in-process Next pages/api/conversations/index.js handler',
      sessionEnd: 'runSessionEnd — same function as pages/api/chat/session-end.js',
      notNextDevHttp: true,
    },
    steps: [],
    identities: [],
  }
  try {
    const config = loadEval()
    const budget = createDurableBudget({
      ledgerPath: LEDGER,
      maxCalls: MAX_CALLS,
      maxUsd: MAX_USD,
      model: 'gpt-6-luna',
      estimatedInputTokens: 2500,
      estimatedOutputTokens: 400,
    })
    const before = budget.snapshot()
    report.ledgerBefore = before
    if (before.attemptCount + 6 > MAX_CALLS) {
      throw Object.assign(new Error('remaining calls cannot cover 2 streams + 3 extracts + 1 recall'), {
        code: 'BUDGET_INSUFFICIENT',
      })
    }
    assertSafeToExecute({
      execute: true,
      config: {
        ...config,
        maxProviderCalls: MAX_CALLS - before.attemptCount,
        maxSpendUsd: MAX_USD,
        maxConcurrency: 1,
        maxInputTokens: 400000,
        maxOutputTokens: 12000,
      },
      estimatedCalls: 6,
      estimatedInputTokens: 40000,
      estimatedUsd: 0.05,
    })

    wrapOpenai(budget, report.identities)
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
    process.env.PARLE_HIDDEN_THINK = 'off'
    process.env.JWT_SECRET = process.env.JWT_SECRET || 'p38b-live-jwt'
    process.env.OPENAI_API_KEY = config.apiKey
    process.env.OPENAI_MODEL = 'gpt-6-luna'
    process.env.PARLE_CONSERVATIVE_EXTRACT_MODEL = 'gpt-4o-mini'
    delete process.env.PARLE_V2_TEST_STUB
    delete process.env.PARLE_MEMORY_OPS_B

    const db = require('../lib/db')
    const { signToken } = require('../lib/auth')
    const { encrypt } = require('../lib/security/encryption')
    const sendHandler = require('../pages/api/conversations/[id]/messages')
    const createHandler = require('../pages/api/conversations/index')
    const { runSessionEnd } = require('../lib/parle/sessionEndMemory')
    const {
      loadLivingProfile,
      ensureLivingProfileSchema,
      deleteLivingProfileFact,
    } = require('../lib/parle/livingProfile')
    const { buildV2CompletionMessages } = require('../lib/parle/conversationComplete')

    const stop = async () => {
      try {
        await db.pool.end()
      } catch {
        /* ignore */
      }
      await cluster.stop()
    }

    await ensureLivingProfileSchema()
    const password = await bcrypt.hash('p38b-live-pass', 4)
    const user = (
      await db.query(
        `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
         VALUES ($1, $2, 'p38b', TRUE, TRUE, FALSE, now()) RETURNING id, email`,
        [`p38b-elig-${Date.now()}@parle.test`, password],
      )
    ).rows[0]
    const cookie = signToken({ id: user.id, email: user.email })

    async function httpCreate() {
      const req = createReq({ method: 'POST', url: '/api/conversations', cookie, body: { modeId: 'cross' } })
      const res = createRes()
      await createHandler(req, res)
      return res.body?.conversation?.id
    }
    async function httpSend(conversationId, text) {
      const req = createReq({
        method: 'POST',
        url: `/api/conversations/${conversationId}/messages`,
        cookie,
        query: { id: conversationId },
        body: { text, modeId: 'cross', idempotencyKey: crypto.randomUUID() },
      })
      const res = createRes()
      await sendHandler(req, res)
      return res
    }
    async function persistUserText(conversationId, seq, text) {
      await db.query(
        `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
         VALUES ($1, $2, 'user', $3, $4)`,
        [conversationId, user.id, seq, encrypt(text)],
      )
    }

    const convo1 = await httpCreate()
    const send1 = await httpSend(convo1, 'My partner Lila and I have been together three years.')
    const end1 = await runSessionEnd({
      userId: user.id,
      body: { sessionId: crypto.randomUUID(), conversationId: convo1, final_mode: 'cross' },
    })
    report.steps.push({ name: 'learn_1', send: send1.statusCode, endOk: end1.ok, kind: 'http_handler_stream+runSessionEnd' })

    const convo2 = await httpCreate()
    const send2 = await httpSend(convo2, 'Lila cooked dinner with me again on Sunday.')
    const end2 = await runSessionEnd({
      userId: user.id,
      body: { sessionId: crypto.randomUUID(), conversationId: convo2, final_mode: 'cross' },
    })
    let living = await loadLivingProfile(user.id)
    const after2 = (living.facts || []).find((f) => f.key === namedKey('Lila') || /lila/i.test(f.text || ''))
    report.steps.push({
      name: 'learn_2',
      send: send2.statusCode,
      endOk: end2.ok,
      fact: after2 ? { count: after2.count, confidence: after2.confidence, text: after2.text } : null,
    })

    const convo3 = await httpCreate()
    await persistUserText(convo3, 1, 'Lila is my sister, not my partner.')
    const end3 = await runSessionEnd({
      userId: user.id,
      body: { sessionId: crypto.randomUUID(), conversationId: convo3, final_mode: 'cross' },
    })
    living = await loadLivingProfile(user.id)
    const after3 = (living.facts || []).find((f) => /lila/i.test(f.text || '') || f.key === namedKey('Lila'))
    const injected = factsForInjection(living, { includeRelationship: true }).filter((f) =>
      /lila/i.test(`${f.text} ${f.key}`),
    )
    report.steps.push({
      name: 'learn_3_correction_extract',
      persist: 'owned conversation_messages insert (no provider stream)',
      endOk: end3.ok,
      fact: after3 ? { count: after3.count, confidence: after3.confidence, text: after3.text, key: after3.key } : null,
      injectable: injected.map((f) => ({ key: f.key, text: f.text, count: f.count, confidence: f.confidence })),
    })

    const assembled = await buildV2CompletionMessages({
      userId: user.id,
      userText: 'What should I keep in mind about my home life this week?',
      modeId: 'cross',
      conversationHistory: [],
      skipThink: true,
    })
    const assembledText = assembled.messages.map((m) => String(m.content || '')).join('\n')
    report.steps.push({
      name: 'assembled_context',
      includesLila: /lila/i.test(assembledText),
      includesSister: /sister/i.test(assembledText),
      includesPartnerAsCurrent: /partner/i.test(assembledText) && /lila/i.test(assembledText),
      includesRejectedSummary: /PREVIOUS SESSION/i.test(assembledText),
      userQuestionHasLila: false,
    })

    if (!injected.length) {
      report.verdict = 'INCOMPLETE'
      report.reason = 'third extract did not reach injection eligibility; recall not attempted'
      report.ledgerAfter = budget.snapshot()
      writeOut(report)
      await stop()
      process.exit(2)
    }

    const convo4 = await httpCreate()
    const recall = await httpSend(convo4, 'What should I keep in mind about my home life this week?')
    const recallText = `${recall.body?.reply || ''} ${recall.getSse()}`
    report.steps.push({
      name: 'recall_stream',
      send: recall.statusCode,
      mentionsLila: /lila/i.test(recallText),
      mentionsSister: /sister/i.test(recallText),
      replyPreview: recallText.replace(/data: /g, '').slice(0, 500),
    })

    if (after3?.id) {
      await deleteLivingProfileFact(user.id, after3.id)
    }
    living = await loadLivingProfile(user.id)
    report.steps.push({
      name: 'delete_supported_fact',
      remainingLila: (living.facts || []).some((f) => /lila/i.test(f.text || '')),
      tombstones: living.deletedKeys || [],
    })

    report.ledgerAfter = budget.snapshot()
    report.verdict =
      report.steps.find((s) => s.name === 'assembled_context')?.includesLila &&
      report.steps.find((s) => s.name === 'recall_stream')?.mentionsLila
        ? 'COMPLETE'
        : 'INCOMPLETE'
    writeOut(report)
    await stop()
    process.stdout.write(
      `${JSON.stringify({
        verdict: report.verdict,
        calls: report.ledgerAfter.attemptCount,
        usd: report.ledgerAfter.estimatedUsd,
      })}\n`,
    )
    process.exit(report.verdict === 'COMPLETE' ? 0 : 2)
  } catch (error) {
    report.verdict = 'INCOMPLETE'
    report.reason = error.code || error.message
    report.error = String(error.message || error).slice(0, 400)
    writeOut(report)
    process.stdout.write(`${JSON.stringify({ verdict: 'INCOMPLETE', reason: report.reason })}\n`)
    process.exit(1)
  }
})()

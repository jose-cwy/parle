#!/usr/bin/env node
/**
 * P3.8b HTTP live memory: actual Next routes, eligible recall, tombstone extract.
 * Continues the append-only durable ledger. Ceiling 25 / US$1.
 */
const fs = require('fs')
const path = require('path')
const crypto = require('crypto')
const { Client } = require('pg')
const bcrypt = require('bcryptjs')
const { createDurableBudget } = require('../lib/parle/eval/p33g2/attemptLedger')
const { assertIsolatedDatabaseUrl } = require('../lib/parle/assertIsolatedDatabase')
const { decrypt } = require('../lib/security/encryption')
const { namedKey } = require('../lib/parle/livingMemoryOps')
const { factsForInjection } = require('../lib/parle/livingProfileCore')

const ROOT = path.join(__dirname, '..')
const LEDGER = path.join(ROOT, 'eval-results', 'p38b-live', 'ledger.jsonl')
const RUNTIME = process.env.PARLE_RUNTIME_JSON || path.join(ROOT, 'eval-results', 'p38b-live', 'http-runtime.json')
const EXTRACT_LOG = path.join(ROOT, 'eval-results', 'p38b-live', 'extract.jsonl')
const CONTEXT_LOG = path.join(ROOT, 'eval-results', 'p38b-live', 'context.jsonl')
const OUT = path.join(ROOT, 'eval-results', 'p38b-live', 'http-live.json')
const MAX_CALLS = 25
const MAX_USD = 1
const PASSWORD = 'p38b-http-pass'
const SISTER = 'Nia'
const DOG = 'Bramble'
const RECALL_Q = "Do you remember my sister's name?"

function writeOut(payload) {
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(payload, null, 2))
}

function cookieFromSetCookie(headers) {
  const raw = headers.getSetCookie ? headers.getSetCookie() : headers.get('set-cookie')
  const list = Array.isArray(raw) ? raw : raw ? [raw] : []
  const hit = list.find((row) => /^hs_session=/i.test(row))
  if (!hit) return ''
  return hit.split(';')[0]
}

function sseText(raw) {
  return String(raw || '')
    .split('\n')
    .filter((line) => line.startsWith('data:'))
    .map((line) => line.slice(5).trim())
    .filter((line) => line && line !== '[DONE]')
    .map((line) => {
      try {
        const parsed = JSON.parse(line)
        return parsed.delta || parsed.text || parsed.reply || ''
      } catch {
        return line
      }
    })
    .join('')
}

function readJsonl(file) {
  if (!fs.existsSync(file)) return []
  return fs
    .readFileSync(file, 'utf8')
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

;(async () => {
  const report = {
    at: new Date().toISOString(),
    transport: 'actual_http_next',
    recallQuestion: RECALL_Q,
    steps: [],
  }
  if (!fs.existsSync(RUNTIME)) throw new Error('missing http-runtime.json; start scripts/p38b-start-http-app.js')
  const runtime = JSON.parse(fs.readFileSync(RUNTIME, 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p38b-http-live' })
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const origin = runtime.origin
  const budget = createDurableBudget({
    ledgerPath: LEDGER,
    maxCalls: MAX_CALLS,
    maxUsd: MAX_USD,
    model: 'gpt-4o-mini',
  })
  report.ledgerBefore = budget.snapshot()

  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const email = `p38b-http-${Date.now()}@parle.test`
  const hash = await bcrypt.hash(PASSWORD, 4)
  const user = (
    await client.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p38bhttp', TRUE, TRUE, FALSE, now()) RETURNING id, email`,
      [email, hash],
    )
  ).rows[0]

  async function loadProfile() {
    const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [user.id])
    if (!row.rows[0]) return { facts: [], deletedKeys: [] }
    try {
      return JSON.parse(decrypt(row.rows[0].payload))
    } catch {
      return JSON.parse(row.rows[0].payload)
    }
  }

  const denied = await fetch(`${origin}/api/conversations`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ modeId: 'cross' }),
  })
  report.steps.push({ name: 'unauthenticated_create', status: denied.status })

  const badLogin = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: 'wrong-password' }),
  })
  report.steps.push({ name: 'bad_login', status: badLogin.status })

  const login = await fetch(`${origin}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  const cookie = cookieFromSetCookie(login.headers)
  if (!cookie) throw new Error(`login_no_cookie status=${login.status}`)
  report.steps.push({ name: 'login', status: login.status, hasCookie: true })

  const headers = { 'content-type': 'application/json', cookie }

  async function httpCreate() {
    const res = await fetch(`${origin}/api/conversations`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ modeId: 'cross' }),
    })
    const body = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(`create ${res.status} ${JSON.stringify(body).slice(0, 200)}`)
    return body.conversation.id
  }

  async function httpSend(conversationId, text) {
    const res = await fetch(`${origin}/api/conversations/${conversationId}/messages`, {
      method: 'POST',
      headers,
      body: JSON.stringify({ text, modeId: 'cross', idempotencyKey: crypto.randomUUID() }),
    })
    const raw = await res.text()
    return { status: res.status, raw, reply: sseText(raw) }
  }

  async function httpSessionEnd(conversationId) {
    const res = await fetch(`${origin}/api/chat/session-end`, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        sessionId: crypto.randomUUID(),
        conversationId,
        final_mode: 'cross',
        message_count: 2,
      }),
    })
    const body = await res.json().catch(() => ({}))
    return { status: res.status, body }
  }

  const learns = [
    `My sister ${SISTER} lives two streets over. My dog ${DOG} sleeps in the hallway.`,
    `${SISTER} brought soup last night. ${DOG} still greets me at the door.`,
    `${SISTER} is my sister. ${DOG} is still my dog.`,
  ]

  for (let i = 0; i < learns.length; i += 1) {
    const convo = await httpCreate()
    const send = await httpSend(convo, learns[i])
    const end = await httpSessionEnd(convo)
    const living = await loadProfile()
    const nia = (living.facts || []).find((f) => /nia/i.test(`${f.text} ${f.key}`))
    const bramble = (living.facts || []).find((f) => /bramble/i.test(`${f.text} ${f.key}`))
    report.steps.push({
      name: `learn_${i + 1}_http`,
      conversationId: convo,
      send: send.status,
      replyPreview: (send.reply || '').slice(0, 180),
      sessionEnd: end.status,
      sessionEndBody: end.body,
      nia: nia ? { key: nia.key, text: nia.text, count: nia.count, confidence: nia.confidence } : null,
      bramble: bramble ? { key: bramble.key, count: bramble.count, confidence: bramble.confidence } : null,
    })
  }

  let living = await loadProfile()
  const nia = (living.facts || []).find((f) => /nia/i.test(`${f.text} ${f.key}`)) || null
  const injectable = factsForInjection(living, { includeRelationship: true }).filter((f) =>
    /nia/i.test(`${f.text} ${f.key}`),
  )
  report.steps.push({
    name: 'eligibility',
    nia: nia ? { id: nia.id, key: nia.key, text: nia.text, count: nia.count, confidence: nia.confidence, origin: nia.origin } : null,
    injectable: injectable.map((f) => ({ key: f.key, text: f.text, count: f.count, confidence: f.confidence })),
    sisterNotPartner: nia ? /sister/i.test(nia.text || '') && !/partner/i.test(nia.text || '') : false,
  })

  if (!injectable.length) {
    report.verdict = 'INCOMPLETE'
    report.reason = 'eligible Nia fact not present after three HTTP extracts'
    report.ledgerAfter = budget.snapshot()
    writeOut(report)
    await client.end()
    process.exit(2)
  }

  const recallConvo = await httpCreate()
  const recall = await httpSend(recallConvo, RECALL_Q)
  const contextRows = readJsonl(CONTEXT_LOG)
  const lastContext = [...contextRows].reverse().find((row) => row.userText === RECALL_Q) || contextRows.at(-1)
  const contextHasNia = /nia/i.test(lastContext?.livingProfileBlock || '')
  const contextHasSister = /sister/i.test(lastContext?.livingProfileBlock || '')
  const contextHasSummary = /PREVIOUS SESSION/i.test(lastContext?.livingProfileBlock || '')
  const mentionsNia = /nia/i.test(recall.reply)
  report.steps.push({
    name: 'recall_http',
    conversationId: recallConvo,
    question: RECALL_Q,
    questionSuppliesName: /nia/i.test(RECALL_Q),
    send: recall.status,
    reply: recall.reply,
    mentionsNia,
    providerContext: {
      hasNia: contextHasNia,
      hasSister: contextHasSister,
      rejectedSummaryInjected: contextHasSummary,
      livingProfileBlock: lastContext?.livingProfileBlock || null,
    },
  })

  const publicProfile = await fetch(`${origin}/api/user/living-profile`, { headers })
  const publicBody = await publicProfile.json().catch(() => ({}))
  const publicNia = (publicBody.groups || [])
    .flatMap((g) => g.items || g.facts || [])
    .find((item) => /nia/i.test(`${item.text} ${item.key} ${item.label || ''}`))
  const factId = publicNia?.id || nia.id
  const del = await fetch(`${origin}/api/user/living-profile?id=${encodeURIComponent(factId)}`, {
    method: 'DELETE',
    headers,
  })
  living = await loadProfile()
  report.steps.push({
    name: 'delete_nia_http',
    status: del.status,
    remainingNia: (living.facts || []).some((f) => /nia/i.test(`${f.text} ${f.key}`)),
    tombstones: living.deletedKeys || [],
    brambleRemains: (living.facts || []).some((f) => /bramble/i.test(`${f.text} ${f.key}`)),
  })

  const extractBefore = readJsonl(EXTRACT_LOG).length
  const recreateConvo = await httpCreate()
  const recreateSend = await httpSend(recreateConvo, `My sister ${SISTER} lives two streets over.`)
  const recreateEnd = await httpSessionEnd(recreateConvo)
  const extractAfter = readJsonl(EXTRACT_LOG)
  const applyRows = extractAfter.slice(extractBefore).filter((row) => row.kind === 'apply' || row.kind === 'raw_extract')
  living = await loadProfile()
  const niaAfter = (living.facts || []).find((f) => /nia/i.test(`${f.text} ${f.key}`))
  report.steps.push({
    name: 'tombstone_live_extract_http',
    send: recreateSend.status,
    sessionEnd: recreateEnd.status,
    sessionEndBody: recreateEnd.body,
    extractEvents: applyRows,
    niaRecreated: Boolean(niaAfter),
    brambleRemains: (living.facts || []).some((f) => /bramble/i.test(`${f.text} ${f.key}`)),
    tombstones: living.deletedKeys || [],
  })

  const laterContext = await fetch(`${origin}/api/conversations`, { method: 'POST', headers, body: JSON.stringify({ modeId: 'cross' }) })
  const laterId = (await laterContext.json()).conversation.id
  await httpSend(laterId, 'What is one thing you already know about me that I have not said in this conversation?')
  const laterLog = [...readJsonl(CONTEXT_LOG)].reverse()[0]
  report.steps.push({
    name: 'post_delete_context',
    injectsNia: /nia/i.test(laterLog?.livingProfileBlock || ''),
    injectsBramble: /bramble/i.test(laterLog?.livingProfileBlock || ''),
    livingProfileBlock: laterLog?.livingProfileBlock || null,
  })

  report.ledgerAfter = budget.snapshot()
  const recallOk = mentionsNia && contextHasNia && !RECALL_Q.toLowerCase().includes('nia')
  const tombOk =
    !niaAfter &&
    applyRows.some(
      (row) =>
        /nia/i.test(JSON.stringify(row.extracted || row.sanitized || row.raw || '')) &&
        (row.rejected || []).some((op) => /tombstone/i.test(op.reason || '') || /nia/i.test(JSON.stringify(op))),
    )
  report.verdict = recallOk && tombOk ? 'COMPLETE' : 'INCOMPLETE'
  if (!recallOk) report.reason = mentionsNia ? 'recall context incomplete' : 'model reply did not use Nia'
  if (recallOk && !tombOk) report.reason = 'tombstone live extract did not show blocked recreation'
  writeOut(report)
  await client.end()
  process.stdout.write(
    `${JSON.stringify({
      verdict: report.verdict,
      calls: report.ledgerAfter.attemptCount,
      usd: report.ledgerAfter.estimatedUsd,
      mentionsNia,
      tombOk,
    })}\n`,
  )
  process.exit(report.verdict === 'COMPLETE' ? 0 : 2)
})().catch((error) => {
  const payload = { verdict: 'INCOMPLETE', error: String(error.message || error).slice(0, 600) }
  writeOut(payload)
  process.stdout.write(`${JSON.stringify(payload)}\n`)
  process.exit(1)
})

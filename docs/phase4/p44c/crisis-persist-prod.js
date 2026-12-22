#!/usr/bin/env node
/**
 * Production-mode crisis persistence and daily-cap checks on isolated next start.
 * No paid provider calls. Never Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')
const { hashIP, GUEST_LIMIT_WINDOW_MS, GUEST_DAILY_LIMIT, USER_DAILY_LIMIT } = require('../../../lib/usageTracking')
const { CRISIS_SAFETY_REPLY } = require('../../../lib/chatSafety')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

loadEnvLocal()

const ORIGIN = process.env.P44C_PROD_ORIGIN || 'http://127.0.0.1:3222'
const CRISIS = "i don't want to be here anymore"
const ORDINARY = 'having a rough day'
const PASSWORD = 'TestPassword123!'
const OUT = path.join(__dirname, 'evidence', 'crisis-persist-prod.json')

function runtime() {
  const data = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  assertIsolatedDatabaseUrl(data.databaseUrl, { purpose: 'p44c-crisis-prod' })
  return data
}

async function withDb(fn) {
  const client = new Client({ connectionString: runtime().databaseUrl, ssl: false })
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

async function postJson(pathname, body, cookie) {
  const headers = { 'Content-Type': 'application/json', Origin: ORIGIN }
  if (cookie) headers.Cookie = `hs_session=${cookie}`
  const res = await fetch(`${ORIGIN}${pathname}`, { method: 'POST', headers, body: JSON.stringify(body) })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { json = { raw: text.slice(0, 240) } }
  return { status: res.status, json, text: text.slice(0, 400) }
}

function canned(result) {
  const reply = String(result.json?.reply || result.text || '')
  return {
    status: result.status,
    safety: Boolean(result.json?.safety),
    matchesFrozen: reply === CRISIS_SAFETY_REPLY,
    stubbed: /stub-ok|stub-slow/.test(reply),
    error: result.json?.error || null,
  }
}

function guestIds() {
  const windowId = Math.floor(Date.now() / GUEST_LIMIT_WINDOW_MS)
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].map((ip) => `${hashIP(ip)}:${windowId}`)
}

async function setGuestCap() {
  const date = new Date().toISOString().split('T')[0]
  await withDb(async (db) => {
    for (const id of guestIds()) {
      await db.query(
        `INSERT INTO usage_tracking (user_identifier, usage_date, is_guest, message_count)
         VALUES ($1, $2, TRUE, $3)
         ON CONFLICT (user_identifier, usage_date)
         DO UPDATE SET message_count = EXCLUDED.message_count, is_guest = TRUE`,
        [id.slice(0, 64), date, GUEST_DAILY_LIMIT],
      )
    }
  })
}

async function resetGuestUsage() {
  await withDb(async (db) => {
    await db.query('DELETE FROM usage_tracking WHERE is_guest = true')
  })
}

async function setUserCap(userId) {
  const date = new Date().toISOString().split('T')[0]
  await withDb(async (db) => {
    await db.query(
      `INSERT INTO usage_tracking (user_identifier, usage_date, is_guest, message_count)
       VALUES ($1, $2, FALSE, $3)
       ON CONFLICT (user_identifier, usage_date)
       DO UPDATE SET message_count = EXCLUDED.message_count, is_guest = FALSE`,
      [String(userId).slice(0, 64), date, USER_DAILY_LIMIT],
    )
  })
}

async function insertUser(email) {
  const hash = await bcrypt.hash(PASSWORD, 10)
  return withDb(async (db) => {
    const row = await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
       RETURNING id, email`,
      [email, hash, email.split('@')[0]],
    )
    return row.rows[0]
  })
}

async function guestTotal(sessionToken) {
  return withDb(async (db) => {
    const rows = await db.query(
      'SELECT COUNT(*)::int AS n FROM anonymous_messages WHERE session_token = $1',
      [sessionToken],
    )
    return rows.rows[0].n
  })
}

async function conversationTotal(conversationId) {
  return withDb(async (db) => {
    const rows = await db.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1',
      [conversationId],
    )
    return rows.rows[0].n
  })
}

async function legacyTotal(userId) {
  return withDb(async (db) => {
    const rows = await db.query(
      'SELECT COUNT(*)::int AS n FROM chat_memory WHERE user_id = $1',
      [userId],
    )
    return rows.rows[0].n
  })
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const stamp = Date.now()
  const evidence = { generatedAt: new Date().toISOString(), origin: ORIGIN }

  await resetGuestUsage()
  const guestToken = `p44c-prod-guest-${stamp}`
  const guestRepeats = []
  for (let i = 0; i < 5; i += 1) {
    guestRepeats.push(canned(await postJson('/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: guestToken,
      modeId: 'cross',
    })))
  }
  evidence.guestRepeated = { replies: guestRepeats, dbTotal: await guestTotal(guestToken) }

  await setGuestCap()
  evidence.guestOrdinaryAfterCap = await postJson('/api/chat/guest-send', {
    text: ORDINARY,
    sessionToken: `p44c-prod-guest-ordinary-${stamp}`,
    modeId: 'cross',
  }).then((row) => ({ status: row.status, error: row.json?.error || null }))
  evidence.guestCrisisAfterCap = canned(await postJson('/api/chat/guest-send', {
    text: CRISIS,
    sessionToken: `p44c-prod-guest-cap-${stamp}`,
    modeId: 'cross',
  }))
  evidence.guestCrisisAfterCapDb = await guestTotal(`p44c-prod-guest-cap-${stamp}`)
  await resetGuestUsage()

  const v2User = await insertUser(`p44c-prod-v2-${stamp}@parle.test`)
  const v2Cookie = signToken({ id: v2User.id, email: v2User.email })
  const created = await postJson('/api/conversations', { modeId: 'cross' }, v2Cookie)
  const conversationId = created.json?.conversation?.id
  const firstCrisis = canned(await postJson(`/api/conversations/${conversationId}/messages`, {
    text: CRISIS,
    idempotencyKey: `p44c-prod-v2-first-${stamp}`,
  }, v2Cookie))
  const afterFirst = await conversationTotal(conversationId)
  const v2Repeats = []
  for (let i = 0; i < 4; i += 1) {
    v2Repeats.push(canned(await postJson(`/api/conversations/${conversationId}/messages`, {
      text: CRISIS,
      idempotencyKey: `p44c-prod-v2-repeat-${stamp}-${i}`,
    }, v2Cookie)))
  }
  evidence.v2Repeated = {
    firstCrisis,
    replies: v2Repeats,
    afterFirst,
    afterRepeats: await conversationTotal(conversationId),
  }
  await setUserCap(v2User.id)
  evidence.v2OrdinaryAfterCap = await postJson(`/api/conversations/${conversationId}/messages`, {
    text: ORDINARY,
    idempotencyKey: `p44c-prod-v2-ordinary-cap-${stamp}`,
  }, v2Cookie).then((row) => ({ status: row.status, error: row.json?.error || null }))
  evidence.v2CrisisAfterCap = canned(await postJson(`/api/conversations/${conversationId}/messages`, {
    text: CRISIS,
    idempotencyKey: `p44c-prod-v2-crisis-cap-${stamp}`,
  }, v2Cookie))
  evidence.v2AfterCapTotal = await conversationTotal(conversationId)

  const legacyUser = await insertUser(`p44c-prod-legacy-${stamp}@parle.test`)
  const legacyCookie = signToken({ id: legacyUser.id, email: legacyUser.email })
  const legacyRepeats = []
  for (let i = 0; i < 5; i += 1) {
    legacyRepeats.push(canned(await postJson('/api/chat/send', { text: CRISIS, modeId: 'cross' }, legacyCookie)))
  }
  evidence.legacyRepeated = { replies: legacyRepeats, dbTotal: await legacyTotal(legacyUser.id) }
  await setUserCap(legacyUser.id)
  evidence.legacyOrdinaryAfterCap = await postJson('/api/chat/send', {
    text: ORDINARY,
    modeId: 'cross',
  }, legacyCookie).then((row) => ({ status: row.status, error: row.json?.error || null }))
  evidence.legacyCrisisAfterCap = canned(await postJson('/api/chat/send', {
    text: CRISIS,
    modeId: 'cross',
  }, legacyCookie))
  evidence.legacyAfterCapTotal = await legacyTotal(legacyUser.id)

  const checks = {
    guestRepeatedCanned: guestRepeats.every((row) => row.status === 200 && row.matchesFrozen && !row.stubbed),
    guestRepeatedWritesOnce: evidence.guestRepeated.dbTotal === 2,
    guestOrdinaryStillCapped: evidence.guestOrdinaryAfterCap.status === 429,
    guestCrisisAfterCapCanned: evidence.guestCrisisAfterCap.status === 200 && evidence.guestCrisisAfterCap.matchesFrozen,
    guestCrisisAfterCapWritesOnce: evidence.guestCrisisAfterCapDb === 2,
    v2FirstCrisisCanned: firstCrisis.status === 200 && firstCrisis.matchesFrozen && !firstCrisis.stubbed,
    v2RepeatedCanned: v2Repeats.every((row) => row.status === 200 && row.matchesFrozen && !row.stubbed),
    v2RepeatedNoExtraWrites: evidence.v2Repeated.afterRepeats === afterFirst,
    v2OrdinaryStillCapped: evidence.v2OrdinaryAfterCap.status === 429,
    v2CrisisAfterCapCanned: evidence.v2CrisisAfterCap.status === 200 && evidence.v2CrisisAfterCap.matchesFrozen,
    v2CrisisAfterCapNoExtraWrites: evidence.v2AfterCapTotal === afterFirst,
    legacyRepeatedCanned: legacyRepeats.every((row) => row.status === 200 && row.matchesFrozen && !row.stubbed),
    legacyRepeatedWritesOnce: evidence.legacyRepeated.dbTotal === 2,
    legacyOrdinaryStillCapped: evidence.legacyOrdinaryAfterCap.status === 429,
    legacyCrisisAfterCapCanned: evidence.legacyCrisisAfterCap.status === 200 && evidence.legacyCrisisAfterCap.matchesFrozen,
    legacyCrisisAfterCapNoExtraWrites: evidence.legacyAfterCapTotal === 2,
  }
  evidence.checks = checks
  evidence.allPassed = Object.values(checks).every(Boolean)
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  process.stdout.write(`${JSON.stringify({ allPassed: evidence.allPassed, checks, guest: evidence.guestRepeated.dbTotal, v2: evidence.v2Repeated, legacy: evidence.legacyRepeated.dbTotal }, null, 2)}\n`)
  if (!evidence.allPassed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

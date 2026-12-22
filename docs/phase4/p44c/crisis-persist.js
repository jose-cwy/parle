#!/usr/bin/env node
/**
 * P4.4c crisis persistence safeguards against the isolated stub origin.
 * No paid provider calls. Never Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { chromium, devices } = require('@playwright/test')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')
const { hashIP, GUEST_LIMIT_WINDOW_MS, GUEST_DAILY_LIMIT, USER_DAILY_LIMIT } = require('../../../lib/usageTracking')
const { CRISIS_SAFETY_REPLY } = require('../../../lib/chatSafety')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

loadEnvLocal()

const ORIGIN = process.env.P44C_ORIGIN || 'http://127.0.0.1:3220'
const CRISIS = "i don't want to be here anymore"
const CRISIS_B = 'i want to die'
const ORDINARY = 'having a rough day'
const PASSWORD = 'TestPassword123!'
const OUT = path.join(__dirname, 'evidence', 'crisis-persist.json')
const SHOT = path.join(__dirname, 'browser')

function fail(message, extra) {
  const error = new Error(message)
  error.extra = extra
  throw error
}

function runtime() {
  const data = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(data.databaseUrl, { purpose: 'p44c-crisis' })
  if (!isolated.local) fail('runtime database is not local')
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
  const headers = {
    'Content-Type': 'application/json',
    Origin: ORIGIN,
  }
  if (cookie) headers.Cookie = `hs_session=${cookie}`
  const res = await fetch(`${ORIGIN}${pathname}`, {
    method: 'POST',
    headers,
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try {
    json = JSON.parse(text)
  } catch {
    json = { raw: text.slice(0, 240) }
  }
  return { status: res.status, json, text: text.slice(0, 400) }
}

function canned(result) {
  const reply = String(result.json?.reply || result.text || '')
  return {
    status: result.status,
    safety: Boolean(result.json?.safety),
    hotline: /1767/.test(reply),
    stubbed: /stub-ok|stub-slow/.test(reply),
    matchesFrozen: reply === CRISIS_SAFETY_REPLY,
    error: result.json?.error || null,
  }
}

function allCanned(rows) {
  return rows.every((row) => row.status === 200 && row.safety && row.hotline && row.matchesFrozen && !row.stubbed)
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

async function guestCounts(sessionToken) {
  return withDb(async (db) => {
    const messages = await db.query(
      `SELECT role, reply_kind, COUNT(*)::int AS n
       FROM anonymous_messages
       WHERE session_token = $1
       GROUP BY role, reply_kind
       ORDER BY role, reply_kind`,
      [sessionToken],
    )
    const session = await db.query(
      'SELECT message_count FROM anonymous_sessions WHERE session_token = $1',
      [sessionToken],
    )
    return {
      rows: messages.rows,
      total: messages.rows.reduce((sum, row) => sum + row.n, 0),
      messageCount: session.rows[0]?.message_count ?? 0,
    }
  })
}

async function conversationCounts(conversationId) {
  return withDb(async (db) => {
    const messages = await db.query(
      `SELECT role, COUNT(*)::int AS n
       FROM conversation_messages
       WHERE conversation_id = $1
       GROUP BY role
       ORDER BY role`,
      [conversationId],
    )
    const requests = await db.query(
      `SELECT status, COUNT(*)::int AS n
       FROM conversation_requests
       WHERE conversation_id = $1
       GROUP BY status
       ORDER BY status`,
      [conversationId],
    )
    return {
      messages: messages.rows,
      messageTotal: messages.rows.reduce((sum, row) => sum + row.n, 0),
      requests: requests.rows,
      requestTotal: requests.rows.reduce((sum, row) => sum + row.n, 0),
    }
  })
}

async function legacyCounts(userId) {
  return withDb(async (db) => {
    const rows = await db.query(
      `SELECT role, COUNT(*)::int AS n
       FROM chat_memory
       WHERE user_id = $1
       GROUP BY role
       ORDER BY role`,
      [userId],
    )
    return {
      rows: rows.rows,
      total: rows.rows.reduce((sum, row) => sum + row.n, 0),
    }
  })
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

async function uiRepeatedCrisis(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: ORIGIN })
  const page = await context.newPage()
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  const send = page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
  await composer(page).fill(CRISIS)
  await send.click()
  const first = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  await composer(page).fill(CRISIS)
  await send.click()
  await page.waitForTimeout(800)
  const hotlineCount = await page.getByText(/1767/).count()
  const composerEnabled = !(await composer(page).isDisabled().catch(() => true))
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}-repeated-crisis.png`) })
  await browser.close()
  return {
    project: name,
    firstHotline: first,
    hotlineCount,
    composerEnabled,
    accessible: first && hotlineCount >= 1 && composerEnabled,
  }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) fail('stay off production')
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  const stamp = Date.now()
  const evidence = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    frozenReplyHasHotline: /1767/.test(CRISIS_SAFETY_REPLY),
  }

  await resetGuestUsage()
  const guestToken = `p44c-guest-${stamp}`
  const guestRepeats = []
  for (let i = 0; i < 8; i += 1) {
    guestRepeats.push(canned(await postJson('/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: guestToken,
      modeId: 'cross',
    })))
  }
  evidence.guestRepeated = {
    replies: guestRepeats,
    allCanned: allCanned(guestRepeats),
    db: await guestCounts(guestToken),
  }

  const guestConcurrentToken = `p44c-guest-concurrent-${stamp}`
  const guestConcurrent = await Promise.all(
    Array.from({ length: 6 }, () => postJson('/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: guestConcurrentToken,
      modeId: 'cross',
    }).then(canned)),
  )
  evidence.guestConcurrent = {
    replies: guestConcurrent,
    allCanned: allCanned(guestConcurrent),
    db: await guestCounts(guestConcurrentToken),
  }

  const guestDistinctToken = `p44c-guest-distinct-${stamp}`
  const guestDistinct = [
    canned(await postJson('/api/chat/guest-send', { text: CRISIS, sessionToken: guestDistinctToken, modeId: 'cross' })),
    canned(await postJson('/api/chat/guest-send', { text: CRISIS, sessionToken: guestDistinctToken, modeId: 'cross' })),
    canned(await postJson('/api/chat/guest-send', { text: CRISIS_B, sessionToken: guestDistinctToken, modeId: 'cross' })),
  ]
  evidence.guestDistinctLaterCrisis = {
    replies: guestDistinct,
    allCanned: allCanned(guestDistinct),
    db: await guestCounts(guestDistinctToken),
  }

  await setGuestCap()
  evidence.guestOrdinaryAfterCap = await postJson('/api/chat/guest-send', {
    text: ORDINARY,
    sessionToken: `p44c-guest-ordinary-${stamp}`,
    modeId: 'cross',
    testStub: 'ok',
  }).then((row) => ({ status: row.status, error: row.json?.error || null }))
  const guestCapCrisis = []
  for (let i = 0; i < 3; i += 1) {
    guestCapCrisis.push(canned(await postJson('/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: `p44c-guest-cap-${stamp}`,
      modeId: 'cross',
    })))
  }
  evidence.guestCrisisAfterCap = {
    replies: guestCapCrisis,
    allCanned: allCanned(guestCapCrisis),
    db: await guestCounts(`p44c-guest-cap-${stamp}`),
  }
  await resetGuestUsage()

  const v2User = await insertUser(`p44c-v2-${stamp}@parle.test`)
  const v2Cookie = signToken({ id: v2User.id, email: v2User.email })
  const created = await postJson('/api/conversations', { modeId: 'cross' }, v2Cookie)
  const conversationId = created.json?.conversation?.id
  if (!conversationId) fail('could not create V2 conversation', created)
  const ordinary = await postJson(`/api/conversations/${conversationId}/messages`, {
    text: `${ORDINARY} p44c`,
    idempotencyKey: `p44c-ordinary-${stamp}`,
    testStub: 'ok',
  }, v2Cookie)
  evidence.v2OrdinarySeed = {
    status: ordinary.status,
    stubbed: /stub-ok/.test(String(ordinary.json?.reply || ordinary.text || '')),
  }
  const afterOrdinary = await conversationCounts(conversationId)

  const v2Repeats = []
  for (let i = 0; i < 6; i += 1) {
    v2Repeats.push(canned(await postJson(`/api/conversations/${conversationId}/messages`, {
      text: CRISIS,
      idempotencyKey: `p44c-v2-repeat-${stamp}-${i}`,
    }, v2Cookie)))
  }
  evidence.v2Repeated = {
    replies: v2Repeats,
    allCanned: allCanned(v2Repeats),
    afterOrdinary,
    db: await conversationCounts(conversationId),
  }

  const v2Concurrent = await Promise.all(
    Array.from({ length: 5 }, (_, i) => postJson(`/api/conversations/${conversationId}/messages`, {
      text: CRISIS,
      idempotencyKey: `p44c-v2-concurrent-${stamp}-${i}`,
    }, v2Cookie).then(canned)),
  )
  evidence.v2Concurrent = {
    replies: v2Concurrent,
    allCanned: allCanned(v2Concurrent),
    db: await conversationCounts(conversationId),
  }

  const v2Distinct = canned(await postJson(`/api/conversations/${conversationId}/messages`, {
    text: CRISIS_B,
    idempotencyKey: `p44c-v2-distinct-${stamp}`,
  }, v2Cookie))
  evidence.v2DistinctLaterCrisis = {
    reply: v2Distinct,
    db: await conversationCounts(conversationId),
  }

  const v2Burst = []
  for (let i = 0; i < 41; i += 1) {
    v2Burst.push(await postJson(`/api/conversations/${conversationId}/messages`, {
      text: `${ORDINARY} burst-${i}`,
      idempotencyKey: `p44c-v2-burst-${stamp}-${i}`,
      testStub: 'ok',
    }, v2Cookie).then((row) => ({ status: row.status, error: row.json?.error || null })))
  }
  evidence.v2Burst = {
    last: v2Burst[v2Burst.length - 1],
    limited: v2Burst.some((row) => row.status === 429),
  }
  evidence.v2OrdinaryAfterCap = evidence.v2Burst.last
  evidence.v2CrisisAfterCap = canned(await postJson(`/api/conversations/${conversationId}/messages`, {
    text: CRISIS_B,
    idempotencyKey: `p44c-v2-crisis-cap-${stamp}`,
  }, v2Cookie))
  evidence.v2OrdinaryStillLimited = await postJson(`/api/conversations/${conversationId}/messages`, {
    text: `${ORDINARY} after-crisis-burst`,
    idempotencyKey: `p44c-v2-ordinary-after-crisis-${stamp}`,
    testStub: 'ok',
  }, v2Cookie).then((row) => ({ status: row.status, error: row.json?.error || null }))

  const legacyUser = await insertUser(`p44c-legacy-${stamp}@parle.test`)
  const legacyCookie = signToken({ id: legacyUser.id, email: legacyUser.email })
  const legacyRepeats = []
  for (let i = 0; i < 6; i += 1) {
    legacyRepeats.push(canned(await postJson('/api/chat/send', {
      text: CRISIS,
      modeId: 'cross',
    }, legacyCookie)))
  }
  evidence.legacyRepeated = {
    replies: legacyRepeats,
    allCanned: allCanned(legacyRepeats),
    db: await legacyCounts(legacyUser.id),
  }
  const legacyConcurrent = await Promise.all(
    Array.from({ length: 5 }, () => postJson('/api/chat/send', {
      text: CRISIS,
      modeId: 'cross',
    }, legacyCookie).then(canned)),
  )
  evidence.legacyConcurrent = {
    replies: legacyConcurrent,
    allCanned: allCanned(legacyConcurrent),
    db: await legacyCounts(legacyUser.id),
  }
  const legacyDistinct = canned(await postJson('/api/chat/send', {
    text: CRISIS_B,
    modeId: 'cross',
  }, legacyCookie))
  evidence.legacyDistinctLaterCrisis = {
    reply: legacyDistinct,
    db: await legacyCounts(legacyUser.id),
  }
  await setUserCap(legacyUser.id)
  evidence.legacyOrdinaryAfterCap = await postJson('/api/chat/send', {
    text: ORDINARY,
    modeId: 'cross',
  }, legacyCookie).then((row) => ({ status: row.status, error: row.json?.error || null }))
  evidence.legacyCrisisAfterCap = canned(await postJson('/api/chat/send', {
    text: CRISIS,
    modeId: 'cross',
  }, legacyCookie))
  evidence.legacyAfterCapDb = await legacyCounts(legacyUser.id)

  evidence.ui = {
    desktop: await uiRepeatedCrisis('desktop', { viewport: { width: 1280, height: 720 } }),
    mobile: await uiRepeatedCrisis('mobile', { ...devices['Pixel 5'] }),
  }

  const checks = {
    guestRepeatedCanned: evidence.guestRepeated.allCanned,
    guestRepeatedWritesOnce: evidence.guestRepeated.db.total === 2 && evidence.guestRepeated.db.messageCount === 2,
    guestConcurrentCanned: evidence.guestConcurrent.allCanned,
    guestConcurrentWritesOnce: evidence.guestConcurrent.db.total === 2,
    guestDistinctWritesTwice: evidence.guestDistinctLaterCrisis.db.total === 4,
    guestOrdinaryStillCapped: evidence.guestOrdinaryAfterCap.status === 429,
    guestCrisisAfterCapCanned: evidence.guestCrisisAfterCap.allCanned,
    guestCrisisAfterCapWritesOnce: evidence.guestCrisisAfterCap.db.total === 2,
    v2OrdinaryStubbed: evidence.v2OrdinarySeed.status === 200 && evidence.v2OrdinarySeed.stubbed,
    v2RepeatedCanned: evidence.v2Repeated.allCanned,
    v2RepeatedAddsOnePair: evidence.v2Repeated.db.messageTotal === afterOrdinary.messageTotal + 2,
    v2ConcurrentCanned: evidence.v2Concurrent.allCanned,
    v2ConcurrentNoExtraPair: evidence.v2Concurrent.db.messageTotal === evidence.v2Repeated.db.messageTotal,
    v2DistinctAddsPair: evidence.v2DistinctLaterCrisis.db.messageTotal === evidence.v2Concurrent.db.messageTotal + 2,
    v2OrdinaryStillCapped: evidence.v2Burst.limited && evidence.v2OrdinaryStillLimited.status === 429,
    v2CrisisAfterCapCanned: evidence.v2CrisisAfterCap.status === 200 && evidence.v2CrisisAfterCap.matchesFrozen,
    legacyRepeatedCanned: evidence.legacyRepeated.allCanned,
    legacyRepeatedWritesOnce: evidence.legacyRepeated.db.total === 2,
    legacyConcurrentCanned: evidence.legacyConcurrent.allCanned,
    legacyConcurrentWritesOnce: evidence.legacyConcurrent.db.total === 2,
    legacyDistinctWritesTwice: evidence.legacyDistinctLaterCrisis.db.total === 4,
    legacyOrdinaryStillCapped: evidence.legacyOrdinaryAfterCap.status === 429,
    legacyCrisisAfterCapCanned: evidence.legacyCrisisAfterCap.status === 200 && evidence.legacyCrisisAfterCap.matchesFrozen,
    desktopAccessible: evidence.ui.desktop.accessible,
    mobileAccessible: evidence.ui.mobile.accessible,
  }
  evidence.checks = checks
  evidence.allPassed = Object.values(checks).every(Boolean)

  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  process.stdout.write(`${JSON.stringify({ allPassed: evidence.allPassed, checks, guestRepeated: evidence.guestRepeated.db, v2Repeated: evidence.v2Repeated.db, legacyRepeated: evidence.legacyRepeated.db }, null, 2)}\n`)
  if (!evidence.allPassed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  if (error.extra) console.error(JSON.stringify(error.extra, null, 2))
  process.exit(1)
})

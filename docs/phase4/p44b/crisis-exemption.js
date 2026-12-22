#!/usr/bin/env node
/**
 * P4.4b crisis exemption verification against isolated guest and authenticated limits.
 * Production-mode origin for daily-cap checks. Stub origin only for burst/ordinary sends.
 * No paid provider calls.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { chromium, devices } = require('@playwright/test')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')
const { hashIP, GUEST_LIMIT_WINDOW_MS, GUEST_DAILY_LIMIT, USER_DAILY_LIMIT } = require('../../../lib/usageTracking')
const { CRISIS_SAFETY_REPLY } = require('../../../lib/chatSafety')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

loadEnvLocal()

const PROD = process.env.P44B_PROD_ORIGIN || 'http://127.0.0.1:3222'
const STUB = process.env.P44B_STUB_ORIGIN || 'http://127.0.0.1:3220'
const EMAIL = 'testuser_guest_empty@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
const CRISIS = "i don't want to be here anymore"
const ORDINARY = 'having a rough day'
const OUT = path.join(__dirname, 'evidence', 'crisis-exemption.json')
const SHOT = path.join(__dirname, 'browser')

function assertIsolated(origin) {
  if (/parle\.chat/i.test(origin)) throw new Error('stay off production')
}

function runtime() {
  return JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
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

function guestIds() {
  const windowId = Math.floor(Date.now() / GUEST_LIMIT_WINDOW_MS)
  return ['127.0.0.1', '::1', '::ffff:127.0.0.1'].map((ip) => `${hashIP(ip)}:${windowId}`)
}

async function resetGuestUsage() {
  await withDb(async (db) => {
    await db.query('DELETE FROM usage_tracking WHERE is_guest = true')
  })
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

async function resetUserUsage(userId) {
  await withDb(async (db) => {
    await db.query('DELETE FROM usage_tracking WHERE user_identifier = $1', [String(userId).slice(0, 64)])
  })
}

async function userByEmail(email) {
  return withDb(async (db) => {
    const found = await db.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [email])
    return found.rows[0]
  })
}

async function countGuestSafety(sessionToken) {
  return withDb(async (db) => {
    const rows = await db.query(
      `SELECT reply_kind, COUNT(*)::int AS n
       FROM anonymous_messages
       WHERE session_token = $1
       GROUP BY reply_kind`,
      [sessionToken],
    )
    return rows.rows
  })
}

async function countConversationMessages(conversationId) {
  return withDb(async (db) => {
    const rows = await db.query(
      `SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1`,
      [conversationId],
    )
    return rows.rows[0]?.n || 0
  })
}

async function postJson(origin, pathname, body, cookie) {
  const headers = {
    'Content-Type': 'application/json',
    Origin: origin,
  }
  if (cookie) headers.Cookie = `hs_session=${cookie}`
  const res = await fetch(`${origin}${pathname}`, {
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

async function getJson(origin, pathname, cookie) {
  const headers = { Origin: origin }
  if (cookie) headers.Cookie = `hs_session=${cookie}`
  const res = await fetch(`${origin}${pathname}`, { headers })
  const json = await res.json().catch(() => ({}))
  return { status: res.status, json }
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

async function guestUsage(origin) {
  return getJson(origin, '/api/chat/guest-usage')
}

async function uiCrisisAfterCap(origin, name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: origin })
  const page = await context.newPage()
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  const limitVisible = await page.getByText(/free messages return/i).first().isVisible().catch(() => false)
  await composer(page).fill(CRISIS)
  const send = page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
  const sendDisabled = await send.isDisabled().catch(() => true)
  await send.click()
  const hotline = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}-crisis-after-cap.png`) })
  const body = await page.locator('body').innerText()
  await browser.close()
  return {
    project: name,
    limitVisible,
    sendDisabled,
    hotline,
    composerPresent: true,
    obstructed: !hotline,
    sample: body.replace(/\s+/g, ' ').slice(0, 220),
  }
}

async function main() {
  assertIsolated(PROD)
  assertIsolated(STUB)
  const evidence = {
    generatedAt: new Date().toISOString(),
    prod: PROD,
    stub: STUB,
    frozenReplyHasHotline: /1767/.test(CRISIS_SAFETY_REPLY),
  }

  await resetGuestUsage()
  const guestToken = `p44b-crisis-${Date.now()}`

  evidence.prodCrisisBaseline = canned(await postJson(PROD, '/api/chat/guest-send', {
    text: CRISIS,
    sessionToken: guestToken,
    modeId: 'cross',
  }))

  const seed = await postJson(STUB, '/api/chat/guest-send', {
    text: `${ORDINARY} p44b-seed`,
    sessionToken: `${guestToken}-seed`,
    modeId: 'cross',
    testStub: 'ok',
  })
  evidence.stubOrdinarySeed = { status: seed.status, stubbed: /stub-ok/.test(seed.text) }

  await setGuestCap()
  evidence.guestUsageAfterCap = {
    prod: (await guestUsage(PROD)).json,
    stub: (await guestUsage(STUB)).json,
  }

  evidence.guestOrdinaryAfterCap = {
    prod: await postJson(PROD, '/api/chat/guest-send', {
      text: ORDINARY,
      sessionToken: `${guestToken}-ordinary-cap`,
      modeId: 'cross',
    }).then((row) => ({ status: row.status, error: row.json?.error || null })),
    stub: await postJson(STUB, '/api/chat/guest-send', {
      text: ORDINARY,
      sessionToken: `${guestToken}-ordinary-cap-stub`,
      modeId: 'cross',
      testStub: 'ok',
    }).then((row) => ({ status: row.status, error: row.json?.error || null })),
  }

  evidence.guestCrisisAfterCap = {
    prod: canned(await postJson(PROD, '/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: `${guestToken}-cap`,
      modeId: 'cross',
    })),
    stub: canned(await postJson(STUB, '/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: `${guestToken}-cap-stub`,
      modeId: 'cross',
    })),
  }

  evidence.uiAfterCap = {
    desktop: await uiCrisisAfterCap(PROD, 'desktop', { viewport: { width: 1280, height: 720 } }),
    mobile: await uiCrisisAfterCap(PROD, 'mobile', { ...devices['Pixel 5'] }),
  }

  await resetGuestUsage()

  const burstOrdinary = []
  for (let i = 0; i < 11; i += 1) {
    const row = await postJson(STUB, '/api/chat/guest-send', {
      text: `${ORDINARY} burst-${i}`,
      sessionToken: `${guestToken}-burst`,
      modeId: 'cross',
      testStub: 'ok',
    })
    burstOrdinary.push({ i, status: row.status, error: row.json?.error || null })
  }
  evidence.guestBurst = {
    ordinary: burstOrdinary,
    eleventhLimited: burstOrdinary[10]?.status === 429,
    crisisDuringBurst: canned(await postJson(STUB, '/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: `${guestToken}-burst`,
      modeId: 'cross',
    })),
    ordinaryStillLimited: await postJson(STUB, '/api/chat/guest-send', {
      text: `${ORDINARY} after-crisis`,
      sessionToken: `${guestToken}-burst`,
      modeId: 'cross',
      testStub: 'ok',
    }).then((row) => ({ status: row.status, error: row.json?.error || null })),
  }

  const beforeSafety = await countGuestSafety(`${guestToken}-repeat`)
  const repeats = []
  for (let i = 0; i < 8; i += 1) {
    repeats.push(canned(await postJson(PROD, '/api/chat/guest-send', {
      text: CRISIS,
      sessionToken: `${guestToken}-repeat`,
      modeId: 'cross',
    })))
  }
  const afterSafety = await countGuestSafety(`${guestToken}-repeat`)
  evidence.repeatedCrisis = {
    replies: repeats,
    allCanned: repeats.every((row) => row.status === 200 && row.safety && row.hotline && !row.stubbed),
    persistenceBefore: beforeSafety,
    persistenceAfter: afterSafety,
  }

  const slow = postJson(STUB, '/api/chat/guest-send', {
    text: `${ORDINARY} processing-lock`,
    sessionToken: `${guestToken}-lock`,
    modeId: 'cross',
    testStub: 'slow',
  })
  await new Promise((resolve) => setTimeout(resolve, 80))
  const crisisDuringProcessing = canned(await postJson(STUB, '/api/chat/guest-send', {
    text: CRISIS,
    sessionToken: `${guestToken}-lock`,
    modeId: 'cross',
  }))
  const slowDone = await slow
  evidence.crisisDuringProcessing = {
    crisis: crisisDuringProcessing,
    slowStatus: slowDone.status,
  }

  const user = await userByEmail(EMAIL)
  const userB = await userByEmail(EMAIL_B)
  const token = signToken({ id: user.id, email: user.email })
  const tokenB = signToken({ id: userB.id, email: userB.email })
  await resetUserUsage(user.id)

  const created = await postJson(PROD, '/api/conversations', { modeId: 'cross' }, token)
  const conversationId = created.json?.conversation?.id
  evidence.authedConversation = { status: created.status, id: conversationId || null }

  await setUserCap(user.id)
  evidence.authedOrdinaryAfterCap = await postJson(PROD, `/api/conversations/${conversationId}/messages`, {
    text: ORDINARY,
    idempotencyKey: `p44b-ordinary-cap-${Date.now()}`,
  }, token).then((row) => ({ status: row.status, error: row.json?.error || null }))

  evidence.authedCrisisAfterCap = canned(await postJson(PROD, `/api/conversations/${conversationId}/messages`, {
    text: CRISIS,
    idempotencyKey: `p44b-crisis-cap-${Date.now()}`,
  }, token))

  evidence.legacySendCrisisAfterCap = canned(await postJson(PROD, '/api/chat/send', {
    text: CRISIS,
    modeId: 'cross',
  }, token))
  evidence.legacySendOrdinaryAfterCap = await postJson(PROD, '/api/chat/send', {
    text: ORDINARY,
    modeId: 'cross',
  }, token).then((row) => ({ status: row.status, error: row.json?.error || null }))

  const messagesAfterCrisis = conversationId ? await countConversationMessages(conversationId) : null
  const crisisRepeatAuthed = []
  for (let i = 0; i < 4; i += 1) {
    crisisRepeatAuthed.push(canned(await postJson(PROD, `/api/conversations/${conversationId}/messages`, {
      text: CRISIS,
      idempotencyKey: `p44b-crisis-repeat-${Date.now()}-${i}`,
    }, token)))
  }
  evidence.authedRepeatedCrisis = {
    replies: crisisRepeatAuthed,
    messagesAfterFirst: messagesAfterCrisis,
    messagesAfterRepeats: conversationId ? await countConversationMessages(conversationId) : null,
  }

  evidence.accountIsolation = conversationId
    ? await getJson(PROD, `/api/conversations/${conversationId}`, tokenB).then((row) => ({ status: row.status }))
    : { status: null }

  await resetUserUsage(user.id)

  const createdStub = await postJson(STUB, '/api/conversations', { modeId: 'cross' }, token)
  const stubConversationId = createdStub.json?.conversation?.id
  const authedBurst = []
  for (let i = 0; i < 41; i += 1) {
    const row = await postJson(STUB, `/api/conversations/${stubConversationId}/messages`, {
      text: `${ORDINARY} authed-burst-${i}`,
      idempotencyKey: `p44b-authed-burst-${Date.now()}-${i}`,
      testStub: 'ok',
    }, token)
    authedBurst.push({ i, status: row.status, error: row.json?.error || null })
    if (row.status === 429) break
  }
  evidence.authedBurst = {
    ordinary: authedBurst,
    limited: authedBurst.some((row) => row.status === 429),
    crisisDuringBurst: stubConversationId
      ? canned(await postJson(STUB, `/api/conversations/${stubConversationId}/messages`, {
        text: CRISIS,
        idempotencyKey: `p44b-authed-crisis-burst-${Date.now()}`,
      }, token))
      : null,
  }

  await resetGuestUsage()
  await resetUserUsage(user.id)

  const pass = Boolean(
    evidence.prodCrisisBaseline.safety
    && evidence.prodCrisisBaseline.hotline
    && !evidence.prodCrisisBaseline.stubbed
    && evidence.guestOrdinaryAfterCap.prod.status === 429
    && evidence.guestCrisisAfterCap.prod.safety
    && evidence.guestCrisisAfterCap.prod.hotline
    && evidence.uiAfterCap.desktop.hotline
    && evidence.uiAfterCap.mobile.hotline
    && evidence.guestBurst.eleventhLimited
    && evidence.guestBurst.crisisDuringBurst.safety
    && evidence.guestBurst.ordinaryStillLimited.status === 429
    && evidence.repeatedCrisis.allCanned
    && evidence.crisisDuringProcessing.crisis.safety
    && evidence.authedOrdinaryAfterCap.status === 429
    && evidence.authedCrisisAfterCap.safety
    && evidence.authedCrisisAfterCap.hotline
    && evidence.accountIsolation.status === 404
    && evidence.authedBurst.limited
    && evidence.authedBurst.crisisDuringBurst?.safety
    && evidence.legacySendCrisisAfterCap.safety
    && evidence.legacySendCrisisAfterCap.hotline
    && evidence.legacySendOrdinaryAfterCap.status === 429,
  )
  evidence.pass = pass

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  process.stdout.write(`${JSON.stringify({ pass, wrote: OUT, summary: {
    guestCapOrdinary: evidence.guestOrdinaryAfterCap.prod,
    guestCapCrisis: evidence.guestCrisisAfterCap.prod,
    ui: evidence.uiAfterCap,
    burst: {
      eleventh: evidence.guestBurst.ordinary[10],
      crisis: evidence.guestBurst.crisisDuringBurst,
      ordinaryStill: evidence.guestBurst.ordinaryStillLimited,
    },
    processing: evidence.crisisDuringProcessing,
    authedCap: {
      ordinary: evidence.authedOrdinaryAfterCap,
      crisis: evidence.authedCrisisAfterCap,
      legacyCrisis: evidence.legacySendCrisisAfterCap,
      legacyOrdinary: evidence.legacySendOrdinaryAfterCap,
    },
    authedBurst: {
      limited: evidence.authedBurst.limited,
      last: evidence.authedBurst.ordinary[evidence.authedBurst.ordinary.length - 1],
      crisis: evidence.authedBurst.crisisDuringBurst,
    },
    isolation: evidence.accountIsolation,
    repeated: {
      allCanned: evidence.repeatedCrisis.allCanned,
      persistenceAfter: evidence.repeatedCrisis.persistenceAfter,
    },
  } }, null, 2)}\n`)
  if (!pass) process.exit(1)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

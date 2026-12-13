const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function mockRes() {
  const res = {
    statusCode: 0,
    headers: {},
    body: null,
    headersSent: false,
    setHeader(key, value) {
      this.headers[key] = value
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      this.headersSent = true
      this.writableEnded = true
      return this
    },
    end() {
      this.writableEnded = true
      return this
    },
  }
  return res
}

function streamRes() {
  const res = {
    statusCode: 0,
    headers: {},
    chunks: [],
    headersSent: false,
    writableEnded: false,
    setHeader(key, value) {
      this.headers[key] = value
    },
    flushHeaders() {
      this.headersSent = true
    },
    write(chunk) {
      this.headersSent = true
      this.chunks.push(String(chunk))
      return true
    },
    end() {
      this.writableEnded = true
    },
    status(code) {
      this.statusCode = code
      return this
    },
    json(body) {
      this.body = body
      this.headersSent = true
      return this
    },
  }
  return res
}

function mockHttpReq({ method = 'GET', cookie, body = null, extraHeaders = {} } = {}) {
  return {
    method,
    headers: {
      host: 'localhost:3000',
      origin: 'http://localhost:3000',
      cookie: cookie || '',
      'x-forwarded-for': `203.0.113.${1 + (Date.now() % 200)}`,
      ...extraHeaders,
    },
    body,
    aborted: false,
    once() {},
    off() {},
  }
}

async function invoke(handlerMod, req, res) {
  const handler = handlerMod.default || handlerMod
  await handler(req, res)
  return res
}

test('P3.4 deprecated memory writes and gamification POST cannot mutate records', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p34-synthetic-jwt'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.PARLE_V2_SKIP_DAILY = '1'

  t.after(async () => {
    try {
      await require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const { signToken } = require('../../lib/auth')
  const memoryHandler = require('../../pages/api/memory/index')
  const progressHandler = require('../../pages/api/gamification/progress')
  const { getUserSettings, updateUserSettings } = require('../../lib/parle/userSettings')
  const { createJournalEntry, listJournalEntries } = require('../../lib/journalDb')
  const fs = require('node:fs')
  const path = require('node:path')
  const {
    createConversation,
    sendConversationMessage,
    getConversation,
  } = require('../../lib/parle/conversations')

  const password = await bcrypt.hash('p34-pass', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p34a', TRUE, TRUE, FALSE, now())
       RETURNING id, email`,
      [`p34-a-${Date.now()}@parle.test`, password],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p34b', TRUE, TRUE, FALSE, now())
       RETURNING id, email`,
      [`p34-b-${Date.now()}@parle.test`, password],
    )
  ).rows[0]

  await db.query(
    `INSERT INTO user_memory (user_id, memory, updated_at)
     VALUES ($1, $2::jsonb, now())`,
    [userA.id, JSON.stringify({ leftover: 'unencrypted-a' })],
  )
  await db.query(
    `INSERT INTO gamification (user_id, streaks, entries_count, quotes_read, chat_interactions, badges)
     VALUES ($1, 3, 4, 5, 6, ARRAY[]::text[])`,
    [userA.id],
  )

  const cookieA = `hs_session=${signToken({ id: userA.id, email: userA.email })}`
  const cookieB = `hs_session=${signToken({ id: userB.id, email: userB.email })}`

  const unauth = await invoke(memoryHandler, mockHttpReq({ method: 'PUT', body: { memory: { x: 1 } } }), mockRes())
  assert.equal(unauth.statusCode, 401)

  const getA = await invoke(memoryHandler, mockHttpReq({ method: 'GET', cookie: cookieA }), mockRes())
  assert.equal(getA.statusCode, 200)
  assert.equal(getA.body?.memory?.leftover, 'unencrypted-a')

  const getB = await invoke(memoryHandler, mockHttpReq({ method: 'GET', cookie: cookieB }), mockRes())
  assert.equal(getB.statusCode, 200)
  assert.deepEqual(getB.body?.memory || {}, {})

  const putA = await invoke(
    memoryHandler,
    mockHttpReq({ method: 'PUT', cookie: cookieA, body: { memory: { leftover: 'mutated' } } }),
    mockRes(),
  )
  assert.equal(putA.statusCode, 410)
  assert.equal(putA.body?.code, 'DEPRECATED_MEMORY_MUTATION')

  const putB = await invoke(
    memoryHandler,
    mockHttpReq({ method: 'PUT', cookie: cookieB, body: { memory: { stolen: true } } }),
    mockRes(),
  )
  assert.equal(putB.statusCode, 410)

  const delA = await invoke(memoryHandler, mockHttpReq({ method: 'DELETE', cookie: cookieA }), mockRes())
  assert.equal(delA.statusCode, 410)

  const afterWrites = await db.query('SELECT memory FROM user_memory WHERE user_id = $1', [userA.id])
  assert.equal(afterWrites.rows[0].memory.leftover, 'unencrypted-a')
  const bRows = await db.query('SELECT memory FROM user_memory WHERE user_id = $1', [userB.id])
  assert.equal(bRows.rows.length, 0)

  const progressGet = await invoke(progressHandler, mockHttpReq({ method: 'GET', cookie: cookieA }), mockRes())
  assert.equal(progressGet.statusCode, 200)
  assert.equal(Number(progressGet.body.chat_interactions), 6)

  const progressPost = await invoke(
    progressHandler,
    mockHttpReq({ method: 'POST', cookie: cookieA, body: { deltaChat: 99, deltaEntries: 99 } }),
    mockRes(),
  )
  assert.equal(progressPost.statusCode, 410)
  assert.equal(progressPost.body?.code, 'DEPRECATED_GAMIFICATION_MUTATION')
  const counters = await db.query('SELECT chat_interactions, entries_count FROM gamification WHERE user_id = $1', [userA.id])
  assert.equal(Number(counters.rows[0].chat_interactions), 6)
  assert.equal(Number(counters.rows[0].entries_count), 4)

  const settings = await getUserSettings(userA.id)
  assert.equal(settings.memory_enabled, true)
  const personalisationOnly = await updateUserSettings(userA.id, {
    memory_enabled: false,
    personalisation_enabled: true,
  })
  assert.equal(personalisationOnly.memory_enabled, false)
  assert.equal(personalisationOnly.personalisation_enabled, true)
  await updateUserSettings(userA.id, { memory_enabled: true, personalisation_enabled: true })

  await createJournalEntry(userA.id, 'p34 journal page', '2026-12-12')
  const journalRows = await listJournalEntries(userA.id)
  assert.equal(journalRows.some((row) => /p34 journal page/.test(row.content || row.plain || '')), true)

  const quotes = JSON.parse(fs.readFileSync(path.join(__dirname, '../../data/quotes.json'), 'utf8'))
  assert.equal(typeof quotes, 'object')
  assert.ok(Object.keys(quotes).length > 0)

  async function* streamOk() {
    yield 'hello from luna stub'
  }
  const chat = await createConversation(userA.id, { modeId: 'cross' })
  const sent = await sendConversationMessage(
    { aborted: false, once() {}, off() {} },
    streamRes(),
    {
      userId: userA.id,
      conversationId: chat.id,
      text: 'p34 conversation turn',
      idempotencyKey: `p34-${Date.now()}`,
      streamFn: streamOk,
    },
  )
  assert.equal(sent.ok, true)
  const loaded = await getConversation(userA.id, chat.id, { limit: 10 })
  assert.equal(loaded.messages.some((row) => row.text === 'p34 conversation turn'), true)
  assert.equal(loaded.messages.some((row) => row.text === 'hello from luna stub'), true)

  const guestSource = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/guest-send.js'), 'utf8')
  assert.equal(guestSource.includes('/api/gamification/progress'), false)
  assert.equal(guestSource.includes('user_memory'), false)

  await db.query('DELETE FROM users WHERE id = $1', [userA.id])
  const goneMemory = await db.query('SELECT 1 FROM user_memory WHERE user_id = $1', [userA.id])
  const goneGame = await db.query('SELECT 1 FROM gamification WHERE user_id = $1', [userA.id])
  assert.equal(goneMemory.rows.length, 0)
  assert.equal(goneGame.rows.length, 0)
  const stillB = await db.query('SELECT id FROM users WHERE id = $1', [userB.id])
  assert.equal(stillB.rows.length, 1)
})

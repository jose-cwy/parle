const test = require('node:test')
const assert = require('node:assert/strict')
const jwt = require('jsonwebtoken')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function mockReq() {
  return { aborted: false, once() {}, off() {} }
}

function mockRes() {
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
  }
  return res
}

async function* streamOk() {
  yield 'hello from luna stub'
}

async function* streamFail() {
  throw Object.assign(new Error('provider_down'), { status: 500 })
}

test('P1.1 authenticated V2 conversations on synthetic local Postgres', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p1-synthetic-jwt-secret'

  t.after(async () => {
    try {
      const db = require('../../lib/db')
      await db.pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const {
    createConversation,
    listConversations,
    getConversation,
    sendConversationMessage,
    deleteConversation,
  } = require('../../lib/parle/conversations')
  const { v2WritesAllowed, assertV2WritesAllowed } = require('../../lib/parle/v2Rollout')
  const { verifyToken } = require('../../lib/auth')
  const moments = require('../../lib/parle/momentsDb')

  const ident = await db.query(
    `SELECT current_setting('neon.branch_id', true) AS branch_id,
            current_setting('neon.project_id', true) AS project_id`,
  )
  assert.equal(ident.rows[0].branch_id, 'br-synthetic-local-only')
  assert.equal(
    await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }),
    true,
  )
  await assertV2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } })

  const passwordHash = await bcrypt.hash('TestPassword123!', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('testuser_a@parle.test', $1, 'testuser_a', TRUE, TRUE, FALSE, now())
       RETURNING id, email, memory_enabled`,
      [passwordHash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('testuser_b@parle.test', $1, 'testuser_b', TRUE, TRUE, FALSE, now())
       RETURNING id, email`,
      [passwordHash],
    )
  ).rows[0]

  const found = await db.query('SELECT password FROM users WHERE email = $1', [userA.email])
  assert.equal(await bcrypt.compare('TestPassword123!', found.rows[0].password), true)
  assert.equal(await bcrypt.compare('wrong-password', found.rows[0].password), false)

  const { signToken } = require('../../lib/auth')
  const token = signToken({ id: userA.id, email: userA.email })
  assert.equal(verifyToken(token).id, userA.id)
  const expired = jwt.sign(
    { id: userA.id, email: userA.email },
    process.env.JWT_SECRET,
    { expiresIn: -10 },
  )
  assert.equal(verifyToken(expired), null)

  const chatA = await createConversation(userA.id, { modeId: 'cross' })
  const chatA2 = await createConversation(userA.id, { modeId: 'vent' })
  const chatB = await createConversation(userB.id, { modeId: 'logical' })
  assert.notEqual(chatA.id, chatB.id)

  const listedA = await listConversations(userA.id)
  assert.equal(listedA.some((row) => row.id === chatB.id), false)
  assert.equal(listedA.some((row) => row.id === chatA.id), true)

  await assert.rejects(() => getConversation(userB.id, chatA.id), /not_found|Not found/i)

  const first = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA.id,
    conversationId: chatA.id,
    text: 'first turn',
    idempotencyKey: 'idem-1',
    streamFn: streamOk,
  })
  assert.equal(first.ok, true)
  const second = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA.id,
    conversationId: chatA.id,
    text: 'second turn',
    idempotencyKey: 'idem-2',
    streamFn: streamOk,
  })
  assert.equal(second.ok, true)

  const reloaded = await getConversation(userA.id, chatA.id, { limit: 20 })
  const roles = reloaded.messages.map((row) => row.role)
  const texts = reloaded.messages.map((row) => row.text)
  assert.equal(roles.filter((role) => role === 'user').length, 2)
  assert.equal(roles.filter((role) => role === 'assistant').length, 2)
  assert.equal(texts[0], 'first turn')
  assert.equal(texts[1], 'hello from luna stub')
  assert.equal(texts[2], 'second turn')
  assert.ok(!String(texts.join(' ')).startsWith('enc:'))

  const replay = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA.id,
    conversationId: chatA.id,
    text: 'first turn',
    idempotencyKey: 'idem-1',
    streamFn: streamOk,
  })
  assert.equal(replay.replay, true)
  const afterReplay = await getConversation(userA.id, chatA.id, { limit: 20 })
  assert.equal(afterReplay.messages.length, reloaded.messages.length)

  const failed = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA.id,
    conversationId: chatA2.id,
    text: 'provider will fail',
    idempotencyKey: 'idem-fail',
    streamFn: streamFail,
  })
  assert.equal(failed.ok, false)
  assert.equal(failed.providerError, true)
  const failedThread = await getConversation(userA.id, chatA2.id, { limit: 20 })
  assert.equal(failedThread.messages.some((row) => row.role === 'assistant'), false)

  await assert.rejects(
    () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userB.id,
        conversationId: chatA.id,
        text: 'cross-account',
        idempotencyKey: 'idem-x',
        streamFn: streamOk,
      }),
    (error) => error.statusCode === 404,
  )

  const moment = await moments.createMoment(userA.id, {
    text: 'keep this memory',
    conversationId: chatA.id,
    source: 'excerpt',
  })
  const keptMoment = await moments.createMoment(userA.id, {
    text: 'detach this memory',
    conversationId: chatA2.id,
    source: 'excerpt',
  })
  const memoryBefore = (
    await db.query('SELECT memory_enabled FROM users WHERE id = $1', [userA.id])
  ).rows[0].memory_enabled

  await deleteConversation(userA.id, chatA.id)
  const listedAfterDelete = await listConversations(userA.id)
  assert.equal(listedAfterDelete.some((row) => row.id === chatA.id), false)
  await assert.rejects(() => getConversation(userA.id, chatA.id), /not_found|Not found/i)
  const deletedRow = await db.query(
    `SELECT status FROM conversations WHERE id = $1 AND user_id = $2`,
    [chatA.id, userA.id],
  )
  assert.equal(deletedRow.rows[0].status, 'deleted')
  const momentsAfter = await moments.listMoments(userA.id)
  assert.equal(momentsAfter.some((row) => row.id === moment.id), false)

  await deleteConversation(userA.id, chatA2.id, { keepMoments: true })
  const detached = await moments.listMoments(userA.id)
  const kept = detached.find((row) => row.id === keptMoment.id)
  assert.ok(kept)
  assert.equal(kept.conversationId, null)
  assert.equal(kept.conversationAvailable, false)
  const memoryAfter = (
    await db.query('SELECT memory_enabled FROM users WHERE id = $1', [userA.id])
  ).rows[0].memory_enabled
  assert.equal(memoryAfter, memoryBefore)

  const other = await getConversation(userB.id, chatB.id, { limit: 10 })
  assert.equal(other.conversation.id, chatB.id)
  assert.equal(other.messages.length, 0)

  await assert.rejects(
    () =>
      assertV2WritesAllowed({
        env: { ...process.env, PARLE_V2_WRITES: '1' },
        query: async () => {
          throw new Error('db down')
        },
      }),
    (error) => error.statusCode === 503 && error.body?.error === 'database_unavailable',
  )
})

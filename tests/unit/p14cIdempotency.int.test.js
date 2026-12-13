const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function mockReq() {
  return { aborted: false, once() {}, off() {} }
}

function mockRes() {
  return {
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
}

async function* streamOk() {
  yield 'stub-ok'
}

function gatedPair() {
  let started = 0
  let release
  const ready = new Promise((resolve) => {
    release = resolve
  })
  return async function* gated() {
    started += 1
    if (started >= 2) release()
    await Promise.race([
      ready,
      new Promise((resolve) => setTimeout(resolve, 2000)),
    ])
    yield 'stub-slow'
  }
}

test('P1.4-C authenticated send idempotency on synthetic Postgres', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p14c-synthetic-jwt'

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
    getConversation,
    sendConversationMessage,
    peekRequest,
    acquireLease,
    persistAssistantIfOwner,
  } = require('../../lib/parle/conversations')
  const { authorizeConversationSend } = require('../../lib/parle/conversationSendPolicy')
  const { getDailyUsage } = require('../../lib/usageTracking')

  const password = await bcrypt.hash('p14c-pass', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'A', FALSE, FALSE, FALSE, now()) RETURNING id`,
      [`p14c-a-${Date.now()}@parle.test`, password],
    )
  ).rows[0].id
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'B', FALSE, FALSE, FALSE, now()) RETURNING id`,
      [`p14c-b-${Date.now()}@parle.test`, password],
    )
  ).rows[0].id

  const chat = await createConversation(userA, { modeId: 'cross' })
  const other = await createConversation(userA, { modeId: 'vent' })

  function userTurns(detail, text) {
    return (detail.messages || []).filter((row) => row.role === 'user' && row.text === text)
  }
  function assistantsAfter(detail, userText) {
    const msgs = detail.messages || []
    const index = msgs.findIndex((row) => row.role === 'user' && row.text === userText)
    if (index < 0) return []
    const following = []
    for (let i = index + 1; i < msgs.length; i += 1) {
      if (msgs[i].role === 'user') break
      if (msgs[i].role === 'assistant') following.push(msgs[i])
    }
    return following
  }

  const keyTwo = `two-${Date.now()}`
  const textTwo = `same-key-two ${keyTwo}`
  const pairStream = gatedPair()
  const two = await Promise.allSettled([
    sendConversationMessage(mockReq(), mockRes(), {
      userId: userA,
      conversationId: chat.id,
      text: textTwo,
      idempotencyKey: keyTwo,
      streamFn: pairStream,
    }),
    sendConversationMessage(mockReq(), mockRes(), {
      userId: userA,
      conversationId: chat.id,
      text: textTwo,
      idempotencyKey: keyTwo,
      streamFn: pairStream,
    }),
  ])
  const twoOk = two.filter((row) => row.status === 'fulfilled' && row.value?.ok)
  const twoBusy = two.filter((row) => row.status === 'rejected' && row.reason?.statusCode === 429)
  assert.equal(twoOk.length, 1, `two concurrent: ${JSON.stringify(two.map((row) => row.status === 'rejected' ? row.reason?.message : row.value))}`)
  assert.equal(twoBusy.length, 1)
  let detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textTwo).length, 1)
  assert.equal(assistantsAfter(detail, textTwo).length, 1)
  const reqTwo = await peekRequest(userA, chat.id, keyTwo)
  assert.equal(reqTwo.status, 'completed')
  assert.ok(reqTwo.id)
  assert.ok(reqTwo.user_message_id)

  const keyFive = `five-${Date.now()}`
  const textFive = `same-key-five ${keyFive}`
  const five = await Promise.allSettled(
    Array.from({ length: 5 }, () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userA,
        conversationId: chat.id,
        text: textFive,
        idempotencyKey: keyFive,
        streamFn: async function* slowFive() {
          await new Promise((resolve) => setTimeout(resolve, 250))
          yield 'five-ok'
        },
      }),
    ),
  )
  assert.equal(five.filter((row) => row.status === 'fulfilled' && row.value?.ok).length, 1)
  assert.equal(five.filter((row) => row.status === 'rejected' && row.reason?.statusCode === 429).length, 4)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textFive).length, 1)
  assert.equal(assistantsAfter(detail, textFive).length, 1)

  const replay = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textFive,
    idempotencyKey: keyFive,
    streamFn: streamOk,
  })
  assert.equal(replay.replay, true)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textFive).length, 1)
  assert.equal(assistantsAfter(detail, textFive).length, 1)

  const keyHang = `hang-${Date.now()}`
  const textHang = `in-flight ${keyHang}`
  let releaseHang
  const hangReady = new Promise((resolve) => {
    releaseHang = resolve
  })
  const hanging = sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textHang,
    idempotencyKey: keyHang,
    streamFn: async function* hang() {
      await hangReady
      yield 'hang-done'
    },
  })
  await new Promise((resolve) => setTimeout(resolve, 80))
  await assert.rejects(
    () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userA,
        conversationId: chat.id,
        text: textHang,
        idempotencyKey: keyHang,
        streamFn: streamOk,
      }),
    (error) => error.statusCode === 429 && error.body?.error === 'processing',
  )
  releaseHang()
  await hanging
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textHang).length, 1)
  assert.equal(assistantsAfter(detail, textHang).length, 1)

  const keyConflict = `conflict-${Date.now()}`
  await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: `original ${keyConflict}`,
    idempotencyKey: keyConflict,
    streamFn: streamOk,
  })
  await assert.rejects(
    () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userA,
        conversationId: chat.id,
        text: `different ${keyConflict}`,
        idempotencyKey: keyConflict,
        streamFn: streamOk,
      }),
    (error) => error.statusCode === 409 && error.body?.error === 'idempotency_conflict',
  )
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, `original ${keyConflict}`).length, 1)
  assert.equal(userTurns(detail, `different ${keyConflict}`).length, 0)

  const keyFail = `fail-${Date.now()}`
  const textFail = `before-token ${keyFail}`
  const failed = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textFail,
    idempotencyKey: keyFail,
    streamFn: async function* boom() {
      throw Object.assign(new Error('provider_down'), { status: 500 })
    },
  })
  assert.equal(failed.ok, false)
  const failRow = await peekRequest(userA, chat.id, keyFail)
  assert.equal(failRow.status, 'failed')
  assert.equal(failRow.assistant_message_id, null)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textFail).length, 1)
  assert.equal(assistantsAfter(detail, textFail).length, 0)
  const recovered = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textFail,
    idempotencyKey: keyFail,
    streamFn: streamOk,
  })
  assert.equal(recovered.ok, true)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textFail).length, 1)
  assert.equal(assistantsAfter(detail, textFail).length, 1)

  const keyPartial = `partial-${Date.now()}`
  const textPartial = `partial ${keyPartial}`
  const partial = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textPartial,
    idempotencyKey: keyPartial,
    streamFn: async function* dripThenFail() {
      yield 'partial-token'
      throw Object.assign(new Error('unavailable'), { status: 503 })
    },
  })
  assert.equal(partial.ok, false)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textPartial).length, 1)
  assert.equal(assistantsAfter(detail, textPartial).length, 0)

  const keyInsert = `insert-fail-${Date.now()}`
  const textInsert = `forced-insert ${keyInsert}`
  await assert.rejects(
    () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userA,
        conversationId: chat.id,
        text: textInsert,
        idempotencyKey: keyInsert,
        failUserInsert: true,
        streamFn: streamOk,
      }),
    /forced_insert_failure/,
  )
  assert.equal(await peekRequest(userA, chat.id, keyInsert), null)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textInsert).length, 0)

  const keyLease = `lease-${Date.now()}`
  const textLease = `expired-lease ${keyLease}`
  const firstLeaseSend = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textLease,
    idempotencyKey: keyLease,
    streamFn: async function* failingFence() {
      throw new Error('provider_down')
    },
  })
  assert.equal(firstLeaseSend.ok, false)
  const storedLease = await peekRequest(userA, chat.id, keyLease)
  const held = await acquireLease(storedLease)
  await db.query(`UPDATE conversation_requests SET lease_expires_at = now() - interval '2 seconds' WHERE id = $1`, [
    held.request.id,
  ])
  const takeover = await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: textLease,
    idempotencyKey: keyLease,
    streamFn: streamOk,
  })
  assert.equal(takeover.ok, true)
  const stale = await persistAssistantIfOwner({
    userId: userA,
    conversationId: chat.id,
    requestId: held.request.id,
    leaseToken: held.request.lease_token,
    text: 'stale-writer-must-not-land',
    userMessageId: storedLease.user_message_id,
  })
  assert.equal(stale, null)
  detail = await getConversation(userA, chat.id)
  assert.equal(userTurns(detail, textLease).length, 1)
  assert.equal(JSON.stringify(detail.messages).includes('stale-writer-must-not-land'), false)
  assert.equal(assistantsAfter(detail, textLease).length, 1)

  const leftKey = `left-${Date.now()}`
  const rightKey = `right-${Date.now()}`
  await Promise.all([
    sendConversationMessage(mockReq(), mockRes(), {
      userId: userA,
      conversationId: chat.id,
      text: `left ${leftKey}`,
      idempotencyKey: leftKey,
      streamFn: streamOk,
    }),
    sendConversationMessage(mockReq(), mockRes(), {
      userId: userA,
      conversationId: other.id,
      text: `right ${rightKey}`,
      idempotencyKey: rightKey,
      streamFn: streamOk,
    }),
  ])
  const left = await getConversation(userA, chat.id)
  const right = await getConversation(userA, other.id)
  assert.equal(userTurns(left, `left ${leftKey}`).length, 1)
  assert.equal(userTurns(right, `right ${rightKey}`).length, 1)
  const seqs = left.messages.map((row) => Number(row.seq || 0)).filter((n) => n > 0)
  if (seqs.length) {
    assert.deepEqual(seqs, [...seqs].sort((a, b) => a - b))
  }

  await assert.rejects(
    () =>
      sendConversationMessage(mockReq(), mockRes(), {
        userId: userB,
        conversationId: chat.id,
        text: 'cross account',
        idempotencyKey: `evil-${Date.now()}`,
        streamFn: streamOk,
      }),
    /not_found/,
  )

  process.env.PARLE_V2_SKIP_DAILY = '0'
  const usageBefore = await getDailyUsage({ userId: userA, ip: '127.0.0.1', isGuest: false })
  const quotaKey = `quota-${Date.now()}`
  const quotaText = `quota ${quotaKey}`
  const quotaReq = { method: 'POST', headers: { 'x-forwarded-for': '127.0.0.1' }, aborted: false, once() {}, off() {} }
  const firstAuth = await authorizeConversationSend(quotaReq, {
    userId: userA,
    conversationId: chat.id,
    text: quotaText,
    idempotencyKey: quotaKey,
  })
  assert.equal(firstAuth.handled, false)
  assert.equal(firstAuth.skipQuota, false)
  const secondAuth = await authorizeConversationSend(quotaReq, {
    userId: userA,
    conversationId: chat.id,
    text: quotaText,
    idempotencyKey: quotaKey,
  })
  assert.equal(secondAuth.skipQuota, true)
  await sendConversationMessage(mockReq(), mockRes(), {
    userId: userA,
    conversationId: chat.id,
    text: quotaText,
    idempotencyKey: quotaKey,
    streamFn: streamOk,
  })
  const usageAfter = await getDailyUsage({ userId: userA, ip: '127.0.0.1', isGuest: false })
  assert.equal(usageAfter.used, usageBefore.used + 1)
})

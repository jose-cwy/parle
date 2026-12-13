process.env.PARLE_SESSION_SUMMARY_GENERATE = '1'
process.env.PARLE_SESSION_END_STUB = '1'
process.env.PARLE_RELATIONSHIP_LEARNING = '1'

const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function uuid() {
  return crypto.randomUUID()
}

test('P3.8 summary and memory lifecycle races', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_WRITES = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p38-synthetic-jwt'

  t.after(async () => {
    try {
      await require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const { encrypt } = require('../../lib/security/encryption')
  const { runSessionEnd, stubComplete } = require('../../lib/parle/sessionEndMemory')
  const { getLastSessionSummary, clearLastSessionSummary } = require('../../lib/parle/preferences')
  const { resetLivingProfile, loadLivingProfile } = require('../../lib/parle/livingProfile')
  const { loadMemoryLifecycle } = require('../../lib/parle/memoryLifecycle')

  const password = await bcrypt.hash('p38-pass', 4)
  const user = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p38', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [`p38-race-${Date.now()}@parle.test`, password],
    )
  ).rows[0]
  const convo = (
    await db.query(
      `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
       VALUES ($1, 'cross', 'live', 'active', now()) RETURNING id`,
      [user.id],
    )
  ).rows[0].id
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3), ($1, $2, 'assistant', 2, $4)`,
    [convo, user.id, encrypt('I miss Kendra on the rooftop.'), encrypt('I hear how much she matters.')],
  )

  async function endWithGate({ beforeRelease, sessionId = uuid() } = {}) {
    let release
    const gate = new Promise((resolve) => {
      release = resolve
    })
    const delayed = async (opts) => {
      const system = String(opts.messages?.[0]?.content || '')
      if (/Summarise this conversation/i.test(system)) await gate
      return stubComplete(opts)
    }
    const pending = runSessionEnd({
      userId: user.id,
      body: { sessionId, conversationId: convo },
      completeFn: delayed,
    })
    await new Promise((resolve) => setImmediate(resolve))
    if (beforeRelease) await beforeRelease()
    release()
    return pending
  }

  const first = await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.equal(first.ok, true)
  assert.match((await getLastSessionSummary(user.id)).summary || '', /Kendra|rooftop|session summary/i)

  const original = await endWithGate({
    beforeRelease: async () => {
      await clearLastSessionSummary(user.id)
      assert.equal((await getLastSessionSummary(user.id)).summary, null)
    },
  })
  assert.equal((await getLastSessionSummary(user.id)).summary, null)
  assert.ok(original.skipped === 'stale_rev' || original.ok)

  await clearLastSessionSummary(user.id)
  const alreadyNull = await endWithGate({
    beforeRelease: async () => {
      await clearLastSessionSummary(user.id)
    },
  })
  assert.equal((await getLastSessionSummary(user.id)).summary, null)
  assert.equal(alreadyNull.skipped, 'stale_rev')

  const resetPending = endWithGate({
    beforeRelease: async () => {
      await resetLivingProfile(user.id)
    },
  })
  const resetResult = await resetPending
  assert.ok(['stale_generation', 'stale_rev'].includes(resetResult.skipped) || resetResult.ok)
  const living = await loadLivingProfile(user.id)
  assert.equal((living.facts || []).length, 0)

  const disablePending = endWithGate({
    beforeRelease: async () => {
      await db.query('UPDATE users SET memory_enabled = FALSE WHERE id = $1', [user.id])
    },
  })
  const disabled = await disablePending
  assert.ok(disabled.skipped === 'memory_disabled' || disabled.skipped === 'stale_generation' || disabled.ok)
  await db.query('UPDATE users SET memory_enabled = TRUE WHERE id = $1', [user.id])
  const genAfterDisable = Number((await loadMemoryLifecycle(user.id)).memory_generation)
  assert.ok(genAfterDisable >= 1)

  const sessionA = uuid()
  const sessionB = uuid()
  const concurrent = await Promise.all([
    runSessionEnd({
      userId: user.id,
      body: { sessionId: sessionA, conversationId: convo },
      completeFn: stubComplete,
    }),
    runSessionEnd({
      userId: user.id,
      body: { sessionId: sessionB, conversationId: convo },
      completeFn: stubComplete,
    }),
  ])
  assert.ok(concurrent.every((row) => row.ok))

  const deletedPending = endWithGate({
    beforeRelease: async () => {
      await db.query(`UPDATE conversations SET status = 'deleted' WHERE id = $1`, [convo])
    },
  })
  const deleted = await deletedPending
  assert.ok(['not_found', 'conversation_changed', 'stale_rev'].includes(deleted.skipped) || deleted.ok)

  await db.query(`UPDATE conversations SET status = 'active' WHERE id = $1`, [convo])
  const fresh = await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.equal(fresh.ok, true)
  assert.ok((await getLastSessionSummary(user.id)).summary)
})

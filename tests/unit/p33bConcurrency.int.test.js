const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function uuid() {
  return crypto.randomUUID()
}

function bounded(promise, label, ms = 15000) {
  let timer
  return Promise.race([
    promise,
    new Promise((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error(`${label} did not start within ${ms}ms; extract gate was not exercised`))
      }, ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

async function insertUser(db, email) {
  const password = await bcrypt.hash('p33b-pass', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
     RETURNING id`,
    [email, password, 'p33b'],
  )
  return row.rows[0].id
}

async function insertConversation(db, userId) {
  const row = await db.query(
    `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
     VALUES ($1, 'cross', 'live', 'active', now())
     RETURNING id`,
    [userId],
  )
  return row.rows[0].id
}

test('P3.3b concurrency: clear-null, memory toggle, reset, deleted conversation', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p33b-synthetic-jwt'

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
  const { loadLivingProfile, ensureLivingProfileSchema, resetLivingProfile } = require('../../lib/parle/livingProfile')
  const { getLastSessionSummary, clearLastSessionSummary } = require('../../lib/parle/preferences')

  await ensureLivingProfileSchema()
  const userId = await insertUser(db, `p33b-${Date.now()}@parle.test`)
  const convo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convo, userId, encrypt('I miss Kendra after the rooftop, and Mei is my sister')],
  )

  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  const firstSummary = (await getLastSessionSummary(userId)).summary
  assert.ok(firstSummary)

  let release
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const delayed = async (opts) => {
    const system = String(opts.messages?.[0]?.content || '')
    if (/Summarise this conversation/i.test(system) || /Extract ONLY/.test(system)) await gate
    return stubComplete(opts)
  }
  const staleClear = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: delayed,
  })
  await clearLastSessionSummary(userId)
  assert.equal((await getLastSessionSummary(userId)).summary, null)
  await clearLastSessionSummary(userId)
  release()
  await staleClear
  assert.equal((await getLastSessionSummary(userId)).summary, null)

  function gatedExtract() {
    let release
    let started
    const gate = new Promise((resolve) => {
      release = resolve
    })
    const startedAt = new Promise((resolve) => {
      started = resolve
    })
    const completeFn = async (opts) => {
      const system = String(opts.messages?.[0]?.content || '')
      if (/Extract ONLY/.test(system)) {
        started()
        await gate
      }
      return stubComplete(opts)
    }
    return { completeFn, startedAt, release }
  }

  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 2, $3)`,
    [convo, userId, encrypt('Please remember Nalani as well')],
  )
  const memGate = gatedExtract()
  const memOff = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: memGate.completeFn,
  })
  await bounded(memGate.startedAt, 'memory-off extract')
  await db.query('UPDATE users SET memory_enabled = FALSE WHERE id = $1', [userId])
  memGate.release()
  await memOff
  await db.query('UPDATE users SET memory_enabled = TRUE WHERE id = $1', [userId])
  const afterOff = await loadLivingProfile(userId)
  assert.equal((afterOff.facts || []).some((f) => /nalani/i.test(JSON.stringify(f))), false)

  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 3, $3)`,
    [convo, userId, encrypt('Please remember Nalani as well')],
  )
  const resetGate = gatedExtract()
  const resetting = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: resetGate.completeFn,
  })
  await bounded(resetGate.startedAt, 'reset extract')
  await resetLivingProfile(userId)
  resetGate.release()
  await resetting
  const afterReset = await loadLivingProfile(userId)
  assert.equal((afterReset.facts || []).some((f) => /nalani/i.test(JSON.stringify(f))), false)

  const convo2 = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convo2, userId, encrypt('Please remember Priya from this chat')],
  )
  const delGate = gatedExtract()
  const deleting = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo2 },
    completeFn: delGate.completeFn,
  })
  await bounded(delGate.startedAt, 'deleted-conversation extract')
  await db.query(`UPDATE conversations SET status = 'deleted', updated_at = now() WHERE id = $1`, [convo2])
  delGate.release()
  const deletedResult = await deleting
  const afterDeleted = await loadLivingProfile(userId)
  assert.equal((afterDeleted.facts || []).some((f) => /priya/i.test(JSON.stringify(f))), false)
  assert.ok(['not_found', 'empty', null, 'provider_failure'].includes(deletedResult.skipped) || deletedResult.ok)
})

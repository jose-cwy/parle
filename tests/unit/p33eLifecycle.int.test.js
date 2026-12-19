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
        reject(new Error(`${label} did not start within ${ms}ms; lifecycle gate was not exercised`))
      }, ms)
    }),
  ]).finally(() => clearTimeout(timer))
}

function gated() {
  let release
  let started
  const gate = new Promise((resolve) => {
    release = resolve
  })
  const startedAt = new Promise((resolve) => {
    started = resolve
  })
  return { gate, release, startedAt, started }
}

async function insertUser(db, email) {
  const password = await bcrypt.hash('p33e-pass', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
     RETURNING id`,
    [email, password, 'p33e'],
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

test('P3.3e lifecycle integrity on synthetic Postgres', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p33e-synthetic-jwt'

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
  const {
    loadLivingProfile,
    ensureLivingProfileSchema,
    resetLivingProfile,
    deleteLivingProfileFact,
  } = require('../../lib/parle/livingProfile')
  const { getLastSessionSummary, clearLastSessionSummary } = require('../../lib/parle/preferences')
  const { loadMemoryLifecycle } = require('../../lib/parle/memoryLifecycle')
  const { updateUserSettings } = require('../../lib/parle/userSettings')
  const { emptyProfile } = require('../../lib/parle/livingProfileCore')

  await ensureLivingProfileSchema()

  const cols = await db.query(
    `SELECT column_name FROM information_schema.columns
     WHERE table_name = 'users' AND column_name IN ('last_session_summary_rev', 'memory_generation')`,
  )
  assert.equal(cols.rows.length, 2)

  const userId = await insertUser(db, `p33e-${Date.now()}@parle.test`)
  const otherId = await insertUser(db, `p33e-b-${Date.now()}@parle.test`)
  const convo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convo, userId, encrypt('I miss Kendra after the rooftop')],
  )

  function delayOn(pattern) {
    const g = gated()
    const completeFn = async (opts) => {
      const system = String(opts.messages?.[0]?.content || '')
      if (pattern.test(system)) {
        g.started()
        await g.gate
      }
      return stubComplete(opts)
    }
    return { ...g, completeFn }
  }

  // 1. NULL summary, clear during generation, stale write rejected
  const life0 = await loadMemoryLifecycle(userId)
  assert.equal(Number(life0.last_session_summary_rev), 0)
  const sumGate = delayOn(/Summarise this conversation/i)
  const staleNull = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: sumGate.completeFn,
  })
  await bounded(sumGate.startedAt, 'initial summary')
  await clearLastSessionSummary(userId)
  sumGate.release()
  const staleNullResult = await staleNull
  assert.equal((await getLastSessionSummary(userId)).summary, null)
  assert.equal(staleNullResult.skipped, 'stale_rev')
  const lifeAfterClear = await loadMemoryLifecycle(userId)
  assert.ok(Number(lifeAfterClear.last_session_summary_rev) >= 1)

  // seed a summary for later tests
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.ok((await getLastSessionSummary(userId)).summary)

  // 2. Existing summary cleared during generation
  const sumGate2 = delayOn(/Summarise this conversation/i)
  const clearing = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: sumGate2.completeFn,
  })
  await bounded(sumGate2.startedAt, 'second summary')
  await clearLastSessionSummary(userId)
  sumGate2.release()
  const clearedResult = await clearing
  assert.equal((await getLastSessionSummary(userId)).summary, null)
  assert.equal(clearedResult.skipped, 'stale_rev')

  // 3. Memory disabled and re-enabled during extraction
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 2, $3)`,
    [convo, userId, encrypt('Please remember Nalani as well')],
  )
  const memGate = delayOn(/Extract ONLY/)
  const toggling = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: memGate.completeFn,
  })
  await bounded(memGate.startedAt, 'memory toggle extract')
  await updateUserSettings(userId, { memory_enabled: false })
  await updateUserSettings(userId, { memory_enabled: true })
  memGate.release()
  await toggling
  const afterToggle = await loadLivingProfile(userId)
  assert.equal((afterToggle.facts || []).some((f) => /nalani/i.test(JSON.stringify(f))), false)

  // 4. Personalisation changed and restored during extraction
  const persGate = delayOn(/Extract ONLY/)
  const persisting = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: persGate.completeFn,
  })
  await bounded(persGate.startedAt, 'personalisation extract')
  await updateUserSettings(userId, { personalisation_enabled: false })
  await updateUserSettings(userId, { personalisation_enabled: true })
  persGate.release()
  await persisting
  const afterPers = await loadLivingProfile(userId)
  assert.equal((afterPers.facts || []).some((f) => /nalani/i.test(JSON.stringify(f))), false)

  // 5. Reset then recreate during extraction
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  const resetGate = delayOn(/Extract ONLY/)
  const resetting = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: resetGate.completeFn,
  })
  await bounded(resetGate.startedAt, 'reset extract')
  await resetLivingProfile(userId)
  const { serializeProfile, saveLivingProfile } = require('../../lib/parle/livingProfile')
  await saveLivingProfile(userId, {
    ...emptyProfile(),
    facts: [
      {
        id: uuid(),
        category: 'situation',
        key: 'person:recreated',
        text: 'Someone you talk about as Recreated.',
        confidence: 0.6,
        count: 2,
        lastSeen: Date.now(),
        lastNamedAt: 0,
      },
    ],
  })
  resetGate.release()
  await resetting
  const afterReset = await loadLivingProfile(userId)
  assert.equal((afterReset.facts || []).some((f) => /nalani/i.test(JSON.stringify(f))), false)
  assert.equal((afterReset.facts || []).some((f) => f.key === 'person:recreated'), true)

  // 6. Two concurrent session-ends keep unrelated facts
  const convoA = await insertConversation(db, userId)
  const convoB = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convoA, userId, encrypt('Please remember Kendra uniquely here')],
  )
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convoB, userId, encrypt('Please remember Mei uniquely here')],
  )
  const aGate = delayOn(/Extract ONLY/)
  const aRun = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convoA },
    completeFn: aGate.completeFn,
  })
  await bounded(aGate.startedAt, 'concurrent extract')
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convoB },
    completeFn: stubComplete,
  })
  aGate.release()
  await aRun
  const concurrent = await loadLivingProfile(userId)
  const keys = (concurrent.facts || []).map((f) => f.key)
  assert.equal(keys.includes('person:mei') || keys.includes('person:kendra') || /mei/i.test(JSON.stringify(concurrent.facts)), true)
  assert.equal(/kendra/i.test(JSON.stringify(concurrent.facts)) && /mei/i.test(JSON.stringify(concurrent.facts)), true)

  // 7. Newer session-end summary not overwritten by older
  await clearLastSessionSummary(userId)
  const oldGate = delayOn(/Summarise this conversation/i)
  const older = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convoA },
    completeFn: oldGate.completeFn,
  })
  await bounded(oldGate.startedAt, 'stale extract')
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convoB },
    completeFn: stubComplete,
  })
  const newerSummary = (await getLastSessionSummary(userId)).summary
  oldGate.release()
  const olderResult = await older
  const afterOlder = (await getLastSessionSummary(userId)).summary
  assert.equal(afterOlder, newerSummary)
  assert.ok(['stale_rev', 'stale_session'].includes(olderResult.skipped))

  // 8. User deletes a fact while extraction pending
  const delConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [delConvo, userId, encrypt('Kendra wrote again today')],
  )
  const beforeDel = await loadLivingProfile(userId)
  const kendraFact = (beforeDel.facts || []).find((f) => f.key === 'person:kendra')
  const delGate = delayOn(/Extract ONLY/)
  const deleting = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: delConvo },
    completeFn: delGate.completeFn,
  })
  await bounded(delGate.startedAt, 'delete extract')
  if (kendraFact) await deleteLivingProfileFact(userId, kendraFact.id)
  delGate.release()
  await deleting
  const afterDel = await loadLivingProfile(userId)
  assert.equal((afterDel.facts || []).some((f) => f.key === 'person:kendra'), false)

  // 9. Same-count content mutation
  const mut = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [mut, userId, encrypt('Please remember Priya from class')],
  )
  const mutGate = delayOn(/Extract ONLY/)
  const mutating = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: mut },
    completeFn: mutGate.completeFn,
  })
  await bounded(mutGate.startedAt, 'mutation extract')
  await db.query(
    `UPDATE conversation_messages SET text_enc = $1 WHERE conversation_id = $2 AND seq = 1`,
    [encrypt('Please remember Jordan instead'), mut],
  )
  mutGate.release()
  const mutResult = await mutating
  const afterMut = await loadLivingProfile(userId)
  assert.equal((afterMut.facts || []).some((f) => /priya/i.test(JSON.stringify(f))), false)
  assert.ok(['conversation_changed', null].includes(mutResult.skipped) || mutResult.ok)

  // 10. Truncation
  const trunc = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3), ($1, $2, 'user', 2, $4)`,
    [trunc, userId, encrypt('Casey one'), encrypt('Casey two remember Casey')],
  )
  const truncGate = delayOn(/Extract ONLY/)
  const truncating = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: trunc },
    completeFn: truncGate.completeFn,
  })
  await bounded(truncGate.startedAt, 'truncation extract')
  await db.query(`DELETE FROM conversation_messages WHERE conversation_id = $1 AND seq = 2`, [trunc])
  truncGate.release()
  const truncResult = await truncating
  assert.equal(truncResult.skipped, 'conversation_changed')

  // 11. Conversation deletion
  const gone = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [gone, userId, encrypt('Please remember Devon')],
  )
  const goneGate = delayOn(/Extract ONLY/)
  const deletingConvo = runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: gone },
    completeFn: goneGate.completeFn,
  })
  await bounded(goneGate.startedAt, 'missing conversation extract')
  await db.query(`UPDATE conversations SET status = 'deleted' WHERE id = $1`, [gone])
  goneGate.release()
  const goneResult = await deletingConvo
  const afterGone = await loadLivingProfile(userId)
  assert.equal((afterGone.facts || []).some((f) => /devon/i.test(JSON.stringify(f))), false)
  assert.ok(['not_found', 'conversation_changed'].includes(goneResult.skipped))

  // 12. Pending generation
  const pending = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [pending, userId, encrypt('Please remember pending Alex')],
  )
  await db.query(
    `INSERT INTO conversation_requests (id, conversation_id, user_id, idempotency_key, status, lease_expires_at)
     VALUES ($1, $2, $3, $4, 'streaming', now() + interval '5 minutes')`,
    [uuid(), pending, userId, `p33e-pending-${Date.now()}`],
  )
  const pendingResult = await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: pending },
    completeFn: stubComplete,
  })
  assert.equal(pendingResult.skipped, 'pending_generation')

  // 13. Provider failure preserves memory
  const beforeFail = await loadLivingProfile(userId)
  const failConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [failConvo, userId, encrypt('Please remember FailName')],
  )
  const failed = await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: failConvo },
    completeFn: async () => {
      throw new Error('provider down')
    },
  })
  assert.ok(failed.ok)
  const afterFail = await loadLivingProfile(userId)
  assert.equal((afterFail.facts || []).some((f) => /failname/i.test(JSON.stringify(f))), false)
  assert.deepEqual(
    (beforeFail.facts || []).filter((f) => f.key === 'person:recreated').map((f) => f.key),
    (afterFail.facts || []).filter((f) => f.key === 'person:recreated').map((f) => f.key),
  )

  // 14. Cross-account blocked
  const cross = await runSessionEnd({
    userId: otherId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.equal(cross.skipped, 'not_found')

  // 15. Memory-off prevents transcript-backed learning
  await updateUserSettings(userId, { memory_enabled: false })
  const offConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [offConvo, userId, encrypt('Please remember OffPerson')],
  )
  const offResult = await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: offConvo },
    completeFn: stubComplete,
  })
  assert.equal(offResult.skipped, 'memory_off')
  await updateUserSettings(userId, { memory_enabled: true })
  const afterOff = await loadLivingProfile(userId)
  assert.equal((afterOff.facts || []).some((f) => /offperson/i.test(JSON.stringify(f))), false)

  // 16. Guest behaviour
  let guestErr
  try {
    await runSessionEnd({ userId: 'guest', body: { sessionId: uuid() }, completeFn: stubComplete })
  } catch (error) {
    guestErr = error
  }
  assert.equal(guestErr?.statusCode, 401)

  // 17. Existing encrypted payloads remain compatible
  const compatible = await loadLivingProfile(userId)
  assert.equal(compatible.version, 1)
  assert.equal(Array.isArray(compatible.facts), true)
  assert.equal(Array.isArray(compatible.deletedKeys), true)
})

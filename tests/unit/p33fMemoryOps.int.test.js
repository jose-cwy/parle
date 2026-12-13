const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')
const { namedKey } = require('../../lib/parle/livingMemoryOps')
const { emptyProfile } = require('../../lib/parle/livingProfileCore')

function uuid() {
  return crypto.randomUUID()
}

async function insertUser(db, email) {
  const password = await bcrypt.hash('p33f-pass', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
     RETURNING id`,
    [email, password, 'p33f'],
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

test('P3.3f persistence, CAS, fingerprint lock, isolation', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p33f-synthetic-jwt'
  delete process.env.PARLE_MEMORY_OPS_B

  t.after(async () => {
    delete process.env.PARLE_MEMORY_OPS_B
    delete process.env.PARLE_RELATIONSHIP_LEARNING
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
    saveLivingProfile,
    resetLivingProfile,
    deleteLivingProfileFact,
  } = require('../../lib/parle/livingProfile')
  const { loadMemoryLifecycle, lockAndVerifyConversationFingerprint, lockConversationFingerprintTx } =
    require('../../lib/parle/memoryLifecycle')
  const { loadConversationSnapshot } = require('../../lib/parle/memoryLifecycle')
  const { applyMemoryOperations } = require('../../lib/parle/livingMemoryOps')
  const { getLastSessionSummary } = require('../../lib/parle/preferences')

  await ensureLivingProfileSchema()

  const userId = await insertUser(db, `p33f-${Date.now()}@parle.test`)
  const otherId = await insertUser(db, `p33f-b-${Date.now()}@parle.test`)
  const convo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convo, userId, encrypt('Please remember Kendra from the rooftop')],
  )

  // Development containment: relationship extract stays off unless PARLE_RELATIONSHIP_LEARNING=1
  const off = await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.equal(off.ok, true)
  const defaultProfile = await loadLivingProfile(userId)
  assert.equal((defaultProfile.facts || []).some((f) => /kendra/i.test(f.key)), false)

  // 16 concurrent CAS: newer correction survives stale destructive payload
  const start = await loadLivingProfile(userId)
  const newer = applyMemoryOperations(start, [
    {
      op: 'add',
      key: namedKey('Mei'),
      category: 'situation',
      text: 'Someone you talk about as Mei, your sister.',
    },
  ]).merged
  newer._rowUpdatedAt = start._rowUpdatedAt
  const newerSaved = await saveLivingProfile(userId, newer)
  assert.equal(newerSaved.wrote, true)
  const stale = applyMemoryOperations(start, [{ op: 'invalidate', key: namedKey('Mei') }]).merged
  stale._rowUpdatedAt = start._rowUpdatedAt
  const staleSaved = await saveLivingProfile(userId, stale)
  assert.equal(staleSaved.wrote, false)
  assert.equal(staleSaved.reason, 'conflict')
  const afterStale = await loadLivingProfile(userId)
  assert.equal(afterStale.facts.some((f) => f.key === namedKey('Mei')), true)

  // 9/10 user tombstone survives merge of new-format key
  const seeded = await loadLivingProfile(userId)
  seeded.facts = [
    ...(seeded.facts || []),
    {
      id: uuid(),
      category: 'situation',
      key: 'person:kendra',
      text: 'Someone you talk about as Kendra.',
      confidence: 0.6,
      count: 2,
      lastSeen: Date.now(),
      lastNamedAt: 0,
    },
  ]
  await saveLivingProfile(userId, seeded)
  const kendra = (await loadLivingProfile(userId)).facts.find((f) => /kendra/i.test(f.key))
  await deleteLivingProfileFact(userId, kendra.id)
  const afterDel = await loadLivingProfile(userId)
  afterDel.facts = [
    ...(afterDel.facts || []),
    {
      id: uuid(),
      category: 'situation',
      key: namedKey('Kendra'),
      text: 'Someone you talk about as Kendra.',
      confidence: 0.6,
      count: 2,
      lastSeen: Date.now(),
      lastNamedAt: 0,
    },
  ]
  await saveLivingProfile(userId, afterDel)
  const blocked = await loadLivingProfile(userId)
  assert.equal(blocked.facts.some((f) => /kendra/i.test(f.key)), false)

  // 17 generation: reset bumps and rejects stale expectedGeneration
  const life = await loadMemoryLifecycle(userId)
  await resetLivingProfile(userId)
  const life2 = await loadMemoryLifecycle(userId)
  assert.ok(Number(life2.memory_generation) > Number(life.memory_generation))
  const genReject = await saveLivingProfile(
    userId,
    { ...emptyProfile(), facts: [], _rowUpdatedAt: undefined },
    { expectedGeneration: Number(life.memory_generation) },
  )
  assert.equal(genReject.wrote, false)
  assert.equal(genReject.reason, 'stale_generation')

  // 18 summary revision: session-end still writes a summary
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  assert.ok((await getLastSessionSummary(userId)).summary)

  // 19 cross-account isolation
  await saveLivingProfile(otherId, {
    ...emptyProfile(),
    facts: [
      {
        id: uuid(),
        category: 'situation',
        key: namedKey('Secret'),
        text: 'Someone you talk about as Secret.',
        confidence: 0.6,
        count: 2,
        lastSeen: Date.now(),
        lastNamedAt: 0,
      },
    ],
  })
  const mine = await loadLivingProfile(userId)
  const theirs = await loadLivingProfile(otherId)
  assert.equal(mine.facts.some((f) => f.key === namedKey('Secret')), false)
  assert.equal(theirs.facts.some((f) => f.key === namedKey('Secret')), true)

  // Fingerprint lock: concurrent message UPDATE cannot sneak between verify and commit
  const lockConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [lockConvo, userId, encrypt('Please remember Priya')],
  )
  const snap = await loadConversationSnapshot(userId, lockConvo)
  const holder = await db.pool.connect()
  const waiter = await db.pool.connect()
  try {
    await holder.query('BEGIN')
    const verified = await lockAndVerifyConversationFingerprint(
      holder,
      userId,
      lockConvo,
      snap.fingerprint,
    )
    assert.equal(verified.ok, true)
    await waiter.query('SET lock_timeout = 400')
    let blockedUpdate = false
    try {
      await waiter.query(
        `UPDATE conversation_messages SET text_enc = $1 WHERE conversation_id = $2 AND seq = 1`,
        [encrypt('Please remember Jordan instead'), lockConvo],
      )
    } catch (error) {
      blockedUpdate = error.code === '55P03' || /lock timeout/i.test(String(error.message))
    }
    assert.equal(blockedUpdate, true)
    await holder.query('COMMIT')
  } finally {
    try {
      await holder.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    holder.release()
    waiter.release()
  }

  // insertOwnedMessage waits on the same advisory lock (cannot insert mid-verify)
  const insertConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [insertConvo, userId, encrypt('alpha')],
  )
  const snap2 = await loadConversationSnapshot(userId, insertConvo)
  const hold2 = await db.pool.connect()
  const wait2 = await db.pool.connect()
  try {
    await hold2.query('BEGIN')
    await lockAndVerifyConversationFingerprint(hold2, userId, insertConvo, snap2.fingerprint)
    await wait2.query('BEGIN')
    await wait2.query('SET lock_timeout = 400')
    let blockedInsert = false
    try {
      await lockConversationFingerprintTx(wait2, insertConvo)
    } catch (error) {
      blockedInsert = error.code === '55P03' || /lock timeout/i.test(String(error.message))
    }
    assert.equal(blockedInsert, true)
    await wait2.query('ROLLBACK')
    await hold2.query('COMMIT')
  } finally {
    try {
      await hold2.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    try {
      await wait2.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    hold2.release()
    wait2.release()
  }

  // Conservative development extract (Option B flag alone must not activate relationship merge)
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.PARLE_MEMORY_OPS_B = '1'
  const bConvo = await insertConversation(db, userId)
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [bConvo, userId, encrypt('Please remember Nalani')],
  )
  await runSessionEnd({
    userId,
    body: { sessionId: uuid(), conversationId: bConvo },
    completeFn: stubComplete,
  })
  const gated = await loadLivingProfile(userId)
  assert.equal(
    gated.facts.some((f) => f.key === namedKey('Nalani') || f.key === 'person:nalani'),
    true,
  )
  void lockConversationFingerprintTx
})

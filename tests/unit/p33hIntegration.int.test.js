const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')
const { namedKey, roleKey } = require('../../lib/parle/livingMemoryOps')
const { emptyProfile, factsForInjection } = require('../../lib/parle/livingProfileCore')
const { CONSERVATIVE_ORIGIN } = require('../../lib/parle/conservativeOrigin')
const { validateConservative } = require('../../lib/parle/conservativeMemory')

function uuid() {
  return crypto.randomUUID()
}

async function insertUser(db, { email, memory = true, personalisation = true }) {
  const password = await bcrypt.hash('p33h-pass', 4)
  const row = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, $4, $5, FALSE, now())
     RETURNING id, email`,
    [email, password, email.split('@')[0], memory, personalisation],
  )
  return row.rows[0]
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

async function insertMessage(db, encrypt, { conversationId, userId, seq, text, role = 'user' }) {
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, $3, $4, $5)`,
    [conversationId, userId, role, seq, encrypt(text)],
  )
}

function completeFromMap(replies) {
  return async ({ messages }) => {
    const system = String(messages?.[0]?.content || '')
    const user = String(messages?.[1]?.content || '')
    if (/information the user explicitly stated/i.test(system)) {
      for (const row of replies) {
        if (row.match.test(user)) return JSON.stringify(row.json)
      }
      return JSON.stringify({ people: [], patterns: [], contradictedKeys: [] })
    }
    throw new Error(`unexpected provider call: ${system.slice(0, 80)}`)
  }
}

test('P3.3h conservative HTTP session-end integration (stubbed provider)', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '0'
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.PARLE_SESSION_SUMMARY_GENERATE = '0'
  process.env.PARLE_SESSION_SUMMARY_INJECT = '0'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p33h-synthetic-jwt'
  delete process.env.PARLE_MEMORY_OPS_B

  t.after(async () => {
    delete process.env.PARLE_RELATIONSHIP_LEARNING
    delete process.env.PARLE_SESSION_SUMMARY_GENERATE
    delete process.env.PARLE_SESSION_SUMMARY_INJECT
    try {
      await require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const { encrypt } = require('../../lib/security/encryption')
  const { runSessionEnd } = require('../../lib/parle/sessionEndMemory')
  const {
    loadLivingProfile,
    ensureLivingProfileSchema,
    deleteLivingProfileFact,
    saveLivingProfile,
  } = require('../../lib/parle/livingProfile')
  const { getLastSessionSummary } = require('../../lib/parle/preferences')
  const { buildV2CompletionMessages } = require('../../lib/parle/conversationComplete')
  const { resolveCrossSessionSummary } = require('../../lib/parle/crossSessionMemory')

  await ensureLivingProfileSchema()
  const user = await insertUser(db, { email: `p33h-${Date.now()}@parle.test` })
  const offUser = await insertUser(db, {
    email: `p33h-off-${Date.now()}@parle.test`,
    memory: false,
    personalisation: true,
  })
  const persUser = await insertUser(db, {
    email: `p33h-pers-${Date.now()}@parle.test`,
    memory: true,
    personalisation: false,
  })
  const convo = await insertConversation(db, user.id)
  const convo2 = await insertConversation(db, user.id)
  const convoOff = await insertConversation(db, offUser.id)
  const convoPers = await insertConversation(db, persUser.id)

  await insertMessage(db, encrypt, {
    conversationId: convo,
    userId: user.id,
    seq: 1,
    text: 'Lila cooked dinner tonight and stayed until ten.',
  })

  const complete = completeFromMap([
    { match: /Lila cooked/, json: { people: [{ name: 'Lila', role: null, qualifier: null }], patterns: [] } },
    { match: /Lila visited/, json: { people: [{ name: 'Lila', role: null, qualifier: null }], patterns: [] } },
    {
      match: /Sora is a classmate/,
      json: {
        people: [{ name: 'Sora', role: 'classmate', qualifier: null }],
        contradictedKeys: ['person:r:ex', 'situation:stage'],
        retract: false,
      },
    },
    {
      match: /invented Wren/,
      json: { people: [], retract: true, contradictedKeys: [namedKey('Wren')], patterns: [] },
    },
    { match: /Two people named Jules/, json: { people: [], uncertainAliases: true, contradictedKeys: [] } },
    { match: /Wren messaged again/, json: { people: [{ name: 'Wren' }], patterns: [] } },
    { match: /Kendra from the rooftop/, json: { people: [{ name: 'Kendra' }], patterns: [] } },
  ])

  const first = await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convo, final_mode: 'Emotional support', user_avg_message_length: 40 },
    completeFn: complete,
  })
  assert.equal(first.ok, true)
  let living = await loadLivingProfile(user.id)
  const lila = living.facts.find((f) => f.key === namedKey('Lila'))
  assert.ok(lila)
  assert.equal(lila.origin, CONSERVATIVE_ORIGIN)
  assert.equal(lila.count, 1)
  assert.equal(factsForInjection(living).some((f) => f.key === namedKey('Lila')), false)
  assert.equal((await getLastSessionSummary(user.id)).summary, null)

  await insertMessage(db, encrypt, {
    conversationId: convo2,
    userId: user.id,
    seq: 1,
    text: 'Lila visited on Sunday again.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convo2 },
    completeFn: complete,
  })
  const convo3 = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convo3,
    userId: user.id,
    seq: 1,
    text: 'Lila visited on Sunday again.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convo3 },
    completeFn: complete,
  })
  living = await loadLivingProfile(user.id)
  const lila2 = living.facts.find((f) => f.key === namedKey('Lila'))
  assert.ok(lila2.count >= 2)
  assert.ok(lila2.confidence >= 0.45)
  const injected = factsForInjection(living, { includeRelationship: true })
  assert.equal(injected.some((f) => f.key === namedKey('Lila')), true)

  const assembled = await buildV2CompletionMessages({
    userId: user.id,
    userText: 'do you remember who cooked?',
    modeId: 'cross',
    conversationHistory: [],
    skipThink: true,
  })
  const joined = assembled.messages.map((m) => m.content).join('\n')
  assert.match(joined, /Lila/)
  assert.doesNotMatch(joined, /PREVIOUS SESSION/)
  assert.doesNotMatch(joined, /always panics/)

  living.facts.push({
    id: uuid(),
    category: 'situation',
    key: roleKey('ex'),
    text: 'Someone you talk about as my ex.',
    confidence: 0.6,
    count: 2,
    lastSeen: Date.now(),
    lastNamedAt: 0,
    origin: CONSERVATIVE_ORIGIN,
  })
  living.facts.push({
    id: uuid(),
    category: 'situation',
    key: 'situation:stage',
    text: 'dating',
    confidence: 0.6,
    count: 2,
    lastSeen: Date.now(),
    lastNamedAt: 0,
    origin: CONSERVATIVE_ORIGIN,
  })
  living.facts.push({
    id: uuid(),
    category: 'situation',
    key: namedKey('Wren'),
    text: 'Someone you talk about as Wren.',
    confidence: 0.6,
    count: 2,
    lastSeen: Date.now(),
    lastNamedAt: 0,
    origin: CONSERVATIVE_ORIGIN,
  })
  living.facts.push({
    id: uuid(),
    category: 'pattern',
    key: 'pattern:always panics',
    text: 'You always panic.',
    confidence: 0.6,
    count: 2,
    lastSeen: Date.now(),
    lastNamedAt: 0,
  })
  await saveLivingProfile(user.id, living)

  const convoCorr = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convoCorr,
    userId: user.id,
    seq: 1,
    text: 'I was wrong — Sora is a classmate, not my ex. We were never dating.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convoCorr },
    completeFn: complete,
  })
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => f.key === roleKey('ex')), false)
  assert.equal((living.deletedKeys || []).some((item) => String(item.id || item).includes('person:r:ex')), false)
  assert.ok(living.facts.some((f) => /sora/i.test(f.key)))
  assert.ok(living.facts.some((f) => f.key === namedKey('Lila')))
  assert.equal(factsForInjection(living).some((f) => String(f.key).startsWith('pattern:')), false)

  const convoRet = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convoRet,
    userId: user.id,
    seq: 1,
    text: 'I invented Wren. Please do not remember Wren.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convoRet },
    completeFn: complete,
  })
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => f.key === namedKey('Wren')), false)
  assert.equal((living.supersededKeys || []).includes(namedKey('Wren')), true)
  assert.equal((living.deletedKeys || []).some((item) => String(item.id || item).includes('wren')), false)

  const wrenGone = living
  const stale = validateConservative(wrenGone, [
    { op: 'invalidate', key: namedKey('Lila'), expectedText: 'outdated text' },
  ])
  assert.equal(stale.rejected.some((op) => op.reason === 'stale_target_content'), true)

  const lilaFact = living.facts.find((f) => f.key === namedKey('Lila'))
  await deleteLivingProfileFact(user.id, lilaFact.id)
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => f.key === namedKey('Lila')), false)

  const convoDel = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convoDel,
    userId: user.id,
    seq: 1,
    text: 'Lila cooked dinner tonight and stayed until ten.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convoDel },
    completeFn: complete,
  })
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => /lila/i.test(f.key)), false)
  assert.ok(living.facts.some((f) => /sora/i.test(f.key)))

  const convoAmb = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convoAmb,
    userId: user.id,
    seq: 1,
    text: 'Two people named Jules messaged. I cannot tell them apart and I have no qualifier.',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convoAmb },
    completeFn: complete,
  })
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => /jules/i.test(f.key)), false)

  await insertMessage(db, encrypt, {
    conversationId: convoOff,
    userId: offUser.id,
    seq: 1,
    text: 'Please remember Kendra from the rooftop',
  })
  await runSessionEnd({
    userId: offUser.id,
    body: { sessionId: uuid(), conversationId: convoOff },
    completeFn: complete,
  })
  const offLiving = await loadLivingProfile(offUser.id)
  assert.equal((offLiving.facts || []).some((f) => /kendra/i.test(f.key)), false)

  await insertMessage(db, encrypt, {
    conversationId: convoPers,
    userId: persUser.id,
    seq: 1,
    text: 'Please remember Kendra from the rooftop',
  })
  await runSessionEnd({
    userId: persUser.id,
    body: { sessionId: uuid(), conversationId: convoPers, user_avg_message_length: 20 },
    completeFn: complete,
  })
  const persLiving = await loadLivingProfile(persUser.id)
  assert.equal((persLiving.facts || []).some((f) => /kendra/i.test(f.key)), false)

  delete process.env.PARLE_RELATIONSHIP_LEARNING
  const convoPaused = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convoPaused,
    userId: user.id,
    seq: 1,
    text: 'Please remember Kendra from the rooftop',
  })
  let extractCalls = 0
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convoPaused },
    completeFn: async (opts) => {
      extractCalls += 1
      return complete(opts)
    },
  })
  assert.equal(extractCalls, 0)
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => /kendra/i.test(f.key)), false)

  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  const convInflight = await insertConversation(db, user.id)
  await insertMessage(db, encrypt, {
    conversationId: convInflight,
    userId: user.id,
    seq: 1,
    text: 'Please remember Kendra from the rooftop',
  })
  await runSessionEnd({
    userId: user.id,
    body: { sessionId: uuid(), conversationId: convInflight },
    completeFn: async (opts) => {
      delete process.env.PARLE_RELATIONSHIP_LEARNING
      return complete(opts)
    },
  })
  living = await loadLivingProfile(user.id)
  assert.equal(living.facts.some((f) => /kendra/i.test(f.key)), false)

  assert.equal(
    resolveCrossSessionSummary({
      memoryEnabled: true,
      lastSessionSummary: 'They talked about Admin.',
    }),
    null,
  )
})

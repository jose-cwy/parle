const test = require('node:test')
const assert = require('node:assert/strict')
process.env.PARLE_RELATIONSHIP_LEARNING = '1'
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function uuid() {
  return crypto.randomUUID()
}

async function insertUser(db, { email, memory = true, personalisation = true }) {
  const password = await bcrypt.hash('p33-pass', 4)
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

async function insertMessage(db, encrypt, { conversationId, userId, role, seq, text }) {
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, $3, $4, $5)`,
    [conversationId, userId, role, seq, encrypt(text)],
  )
}

test('P3.3 tombstones, summary clear, and setting contracts', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p33-synthetic-jwt'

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
  const { getUserChatSettings, getLastSessionSummary, clearLastSessionSummary } = require('../../lib/parle/preferences')
  const {
    loadLivingProfile,
    deleteLivingProfileFact,
    ensureLivingProfileSchema,
  } = require('../../lib/parle/livingProfile')
  const { insertChatMessage } = require('../../lib/chatMemoryDb')

  await ensureLivingProfileSchema()
  const userA = await insertUser(db, { email: `p33-a-${Date.now()}@parle.test` })
  const userB = await insertUser(db, { email: `p33-b-${Date.now()}@parle.test` })
  const userOff = await insertUser(db, {
    email: `p33-off-${Date.now()}@parle.test`,
    memory: false,
    personalisation: true,
  })
  const userPers = await insertUser(db, {
    email: `p33-pers-${Date.now()}@parle.test`,
    memory: false,
    personalisation: true,
  })

  const convo = await insertConversation(db, userA.id)
  await insertMessage(db, encrypt, {
    conversationId: convo,
    userId: userA.id,
    role: 'user',
    seq: 1,
    text: 'I miss Kendra after the rooftop, and Mei is my sister',
  })
  try {
    await insertChatMessage(userA.id, 'user', 'LEGACY_POISON Zara')
  } catch {
    await db.query(`INSERT INTO chat_memory (user_id, role, text) VALUES ($1, 'user', $2)`, [
      userA.id,
      encrypt('LEGACY_POISON Zara'),
    ])
  }

  await runSessionEnd({
    userId: userA.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  let living = await loadLivingProfile(userA.id)
  const kendra = living.facts.find((f) => /kendra/i.test(f.text || f.key))
  const mei = living.facts.find((f) => /mei/i.test(f.text || f.key))
  assert.ok(kendra)
  assert.ok(mei)

  await deleteLivingProfileFact(userA.id, kendra.id)
  living = await loadLivingProfile(userA.id)
  assert.equal(living.facts.some((f) => /kendra/i.test(f.text || f.key)), false)
  assert.equal(living.facts.some((f) => /mei/i.test(f.text || f.key)), true)

  await runSessionEnd({
    userId: userA.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: stubComplete,
  })
  living = await loadLivingProfile(userA.id)
  assert.equal(living.facts.some((f) => /kendra/i.test(f.text || f.key)), false)
  assert.equal(living.facts.some((f) => /mei/i.test(f.text || f.key)), true)

  let releaseExtract
  const gate = new Promise((resolve) => {
    releaseExtract = resolve
  })
  const delayed = async (opts) => {
    const system = String(opts.messages?.[0]?.content || '')
    if (/Extract ONLY/.test(system)) await gate
    return stubComplete(opts)
  }
  const inflight = runSessionEnd({
    userId: userA.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: delayed,
  })
  living = await loadLivingProfile(userA.id)
  const meiNow = living.facts.find((f) => /mei/i.test(f.text || f.key))
  if (meiNow) await deleteLivingProfileFact(userA.id, meiNow.id)
  releaseExtract()
  await inflight
  living = await loadLivingProfile(userA.id)
  assert.equal(living.facts.some((f) => /mei/i.test(f.text || f.key)), false)
  assert.equal(living.facts.some((f) => /kendra/i.test(f.text || f.key)), false)

  const settings = await getUserChatSettings(userA.id)
  assert.match(settings.last_session_summary || '', /Kendra|Mei|rooftop/i)
  const viewed = await getLastSessionSummary(userA.id)
  assert.ok(viewed.hasSummary)
  const otherView = await getLastSessionSummary(userB.id)
  assert.equal(otherView.summary, null)

  let releaseSummary
  const summaryGate = new Promise((resolve) => {
    releaseSummary = resolve
  })
  const delayedSummary = async (opts) => {
    const system = String(opts.messages?.[0]?.content || '')
    if (/Summarise this conversation/i.test(system)) await summaryGate
    return stubComplete(opts)
  }
  const stale = runSessionEnd({
    userId: userA.id,
    body: { sessionId: uuid(), conversationId: convo },
    completeFn: delayedSummary,
  })
  await clearLastSessionSummary(userA.id)
  assert.equal((await getLastSessionSummary(userA.id)).summary, null)
  releaseSummary()
  const staleResult = await stale
  assert.ok(
    ['newer_summary', 'stale_session', 'stale_rev', null].includes(staleResult.skipped) || staleResult.ok,
  )
  assert.equal((await getLastSessionSummary(userA.id)).summary, null)

  living = await loadLivingProfile(userA.id)
  const core = require('../../lib/parle/livingProfileCore')
  living = core.mergeExtractedFacts(
    {
      ...core.emptyProfile(),
      facts: [
        {
          id: 'stage-old',
          category: 'situation',
          key: 'situation:stage',
          text: 'dating',
          confidence: 0.6,
          count: 2,
          lastSeen: Date.now(),
        },
        {
          id: 'person-old',
          category: 'situation',
          key: 'person:jordan',
          text: 'Someone you talk about as Jordan.',
          confidence: 0.6,
          count: 2,
          lastSeen: Date.now(),
        },
      ],
    },
    {
      people: ['Alex'],
      stage: 'classmates',
      contradictedKeys: ['situation:stage', 'person:jordan'],
    },
  )
  assert.equal(living.facts.some((f) => f.key === 'person:jordan'), false)
  assert.equal(living.facts.some((f) => f.key === 'situation:stage' && /classmates/i.test(f.text)), true)
  assert.equal(living.facts.some((f) => f.key === 'situation:stage' && /dating/i.test(f.text)), false)
  assert.equal(core.factsForInjection(living).some((f) => /jordan/i.test(f.text)), false)

  const offConv = await insertConversation(db, userOff.id)
  await insertMessage(db, encrypt, {
    conversationId: offConv,
    userId: userOff.id,
    role: 'user',
    seq: 1,
    text: 'Please remember Priya',
  })
  await runSessionEnd({
    userId: userOff.id,
    body: { sessionId: uuid(), conversationId: offConv },
    completeFn: stubComplete,
  })
  const offLiving = await loadLivingProfile(userOff.id)
  assert.equal((offLiving.facts || []).some((f) => /priya/i.test(JSON.stringify(f))), false)
  assert.equal((await getLastSessionSummary(userOff.id)).summary, null)

  const persConv = await insertConversation(db, userPers.id)
  await insertMessage(db, encrypt, {
    conversationId: persConv,
    userId: userPers.id,
    role: 'user',
    seq: 1,
    text: 'short notes only',
  })
  await runSessionEnd({
    userId: userPers.id,
    body: {
      sessionId: uuid(),
      conversationId: persConv,
      user_avg_message_length: 20,
      final_mode: 'Just vent',
    },
    completeFn: stubComplete,
  })
  const knobs = await require('../../lib/parle/preferences').getOrCreateProfile(userPers.id)
  assert.ok(knobs)
  const persLiving = await loadLivingProfile(userPers.id)
  assert.equal((persLiving.facts || []).some((f) => f.category === 'situation'), false)

  const failConv = await insertConversation(db, userA.id)
  await insertMessage(db, encrypt, {
    conversationId: failConv,
    userId: userA.id,
    role: 'user',
    seq: 1,
    text: 'Casey provider fail',
  })
  await db.query('UPDATE users SET last_session_summary = $1 WHERE id = $2', [
    encrypt('keep-this-summary'),
    userA.id,
  ])
  const failed = await runSessionEnd({
    userId: userA.id,
    body: { sessionId: uuid(), conversationId: failConv },
    completeFn: async () => {
      throw new Error('provider_down')
    },
  })
  assert.equal(failed.skipped, 'provider_failure')
  assert.match((await getLastSessionSummary(userA.id)).summary || '', /keep-this-summary/)

  await assert.rejects(
    () => runSessionEnd({ userId: uuid(), body: { sessionId: uuid(), conversationId: convo } }),
    (error) => error.statusCode === 401,
  )

  const { developmentPromptSha, APPROVED_CANDIDATE_SHA } = require('../../lib/parle/devPrompt')
  const { hashPromptFiles } = require('../../lib/parle/eval/hash')
  const hashes = hashPromptFiles(process.cwd())
  assert.equal(developmentPromptSha(), APPROVED_CANDIDATE_SHA)
  assert.equal(
    hashes.files['lib/parle/prompts.js'],
    '9296f2d60bf3c011fe54a62c764524ad35bd5cb70561c430825a59ab73f5cb8f',
  )
})

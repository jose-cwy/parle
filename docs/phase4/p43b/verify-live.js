#!/usr/bin/env node
/**
 * P4.3b live privacy verification against the isolated synthetic origin.
 * Uses stubbed replies only. Never Neon, never paid providers.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { request, cookieHeader, uniqueIp } = require('../../../lib/parle/eval/nodeHttp')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { encrypt, decrypt } = require('../../../lib/security/encryption')
const { emptyProfile, createFact } = require('../../../lib/parle/livingProfileCore')
const { namedKey } = require('../../../lib/parle/livingMemoryOps')
const { SYNTHETIC_LOCAL_BRANCH_ID } = require('../../../scripts/rehearsalEnv')

const ORIGIN = process.env.P43B_ORIGIN || 'http://127.0.0.1:3220'
const OUT = path.join(__dirname, 'evidence', 'live-verification.json')
const PASSWORD = 'TestPassword123!'

function fail(message, extra) {
  const error = new Error(message)
  error.extra = extra
  throw error
}

function loadRuntime() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p43b-live' })
  if (!isolated.local) fail('runtime database is not local')
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  return runtime
}

async function withClient(runtime, fn) {
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

async function login(email) {
  const res = await request(ORIGIN, '/api/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp() },
    body: { email, password: PASSWORD },
  })
  if (res.status !== 200) fail(`login failed for ${email}`, { status: res.status, body: res.body.slice(0, 200) })
  return cookieHeader(res.cookies)
}

async function api(cookie, pathname, { method = 'GET', body } = {}) {
  return request(ORIGIN, pathname, {
    method,
    headers: {
      cookie,
      'x-forwarded-for': uniqueIp(),
    },
    body,
  })
}

function parseJson(res) {
  try {
    return JSON.parse(res.body)
  } catch {
    return null
  }
}

async function insertDisposableUser(client, email) {
  const hash = await bcrypt.hash(PASSWORD, 10)
  const row = await client.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
     RETURNING id, email`,
    [email, hash, email.split('@')[0]],
  )
  return row.rows[0]
}

function seedProfile() {
  const kendra = createFact({
    category: 'situation',
    key: namedKey('Kendra'),
    text: 'Someone you talk about as Kendra.',
    confidence: 0.8,
  })
  kendra.count = 3
  const mei = createFact({
    category: 'situation',
    key: namedKey('Mei'),
    text: 'Someone you talk about as Mei.',
    confidence: 0.8,
  })
  mei.count = 3
  return {
    profile: { ...emptyProfile(), facts: [kendra, mei], deletedKeys: [] },
    kendra,
    mei,
  }
}

async function persistProfile(client, userId, profile) {
  const payload = encrypt(JSON.stringify(profile))
  await client.query(
    `INSERT INTO user_living_profile (user_id, payload, updated_at)
     VALUES ($1, $2, now())
     ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
    [userId, payload],
  )
}

async function loadProfile(client, userId) {
  const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])
  if (!row.rows[0]) return null
  return JSON.parse(decrypt(row.rows[0].payload))
}

function publicHas(body, name) {
  return JSON.stringify(body || {}).toLowerCase().includes(String(name).toLowerCase())
}

async function main() {
  const runtime = loadRuntime()
  const evidence = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    host: '127.0.0.1',
    checks: {},
  }

  await withClient(runtime, async (client) => {
    const ident = await client.query(
      "SELECT current_setting('neon.branch_id', true) AS branch_id",
    )
    if (ident.rows[0].branch_id !== SYNTHETIC_LOCAL_BRANCH_ID) {
      fail('synthetic branch mismatch', ident.rows[0])
    }
    evidence.branchId = ident.rows[0].branch_id
  })

  const stamp = Date.now()
  const memoryEmail = `p43b-memory-${stamp}@parle.test`
  const deleteEmail = `p43b-delete-${stamp}@parle.test`
  const otherEmail = `p43b-other-${stamp}@parle.test`

  const users = await withClient(runtime, async (client) => ({
    memory: await insertDisposableUser(client, memoryEmail),
    deleted: await insertDisposableUser(client, deleteEmail),
    other: await insertDisposableUser(client, otherEmail),
  }))

  const memoryCookie = await login(memoryEmail)
  const deleteCookie = await login(deleteEmail)
  const otherCookie = await login(otherEmail)

  const seeded = seedProfile()
  await withClient(runtime, async (client) => {
    await persistProfile(client, users.memory.id, seeded.profile)
    await client.query(
      `UPDATE users SET last_session_summary = $2, last_session_summary_rev = COALESCE(last_session_summary_rev, 0)
       WHERE id = $1`,
      [users.memory.id, encrypt('They talked about Kendra and Mei.')],
    )
  })

  const listed = await api(memoryCookie, '/api/user/living-profile')
  const listedBody = parseJson(listed)
  if (listed.status !== 200 || !publicHas(listedBody, 'Kendra') || !publicHas(listedBody, 'Mei')) {
    fail('seeded facts not visible through living-profile', { status: listed.status, body: listed.body.slice(0, 300) })
  }

  const removed = await api(memoryCookie, '/api/user/living-profile', {
    method: 'DELETE',
    body: { id: seeded.kendra.id },
  })
  const removedBody = parseJson(removed)
  if (removed.status !== 200 || publicHas(removedBody, 'Kendra') || !publicHas(removedBody, 'Mei')) {
    fail('fact removal API did not drop Kendra while keeping Mei', { status: removed.status, body: removed.body.slice(0, 300) })
  }

  const afterRemove = await withClient(runtime, (client) => loadProfile(client, users.memory.id))
  const kendraGone = !(afterRemove.facts || []).some((f) => /kendra/i.test(f.text || f.key))
  const meiKept = (afterRemove.facts || []).some((f) => /mei/i.test(f.text || f.key))
  const tombstone = (afterRemove.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))
  if (!kendraGone || !meiKept || !tombstone) {
    fail('stored living profile did not record fact removal and tombstone', afterRemove)
  }

  const { mergeExtractedFacts } = require('../../../lib/parle/livingProfileCore')
  const { saveLivingProfile, loadLivingProfile } = require('../../../lib/parle/livingProfile')
  process.env.DATABASE_URL = runtime.databaseUrl
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  const resurrected = mergeExtractedFacts(afterRemove, { people: ['Kendra', 'Mei'] })
  const loadedAfterRemove = await loadLivingProfile(users.memory.id)
  const saved = await saveLivingProfile(users.memory.id, resurrected)
  const storedAfterResurrect = await withClient(runtime, (client) => loadProfile(client, users.memory.id))
  if (!saved?.wrote) fail('could not persist resurrection attempt', saved)
  if ((storedAfterResurrect.facts || []).some((f) => /kendra/i.test(f.text || f.key))) {
    fail('stored profile resurrected Kendra after tombstone', storedAfterResurrect)
  }
  if (!(storedAfterResurrect.facts || []).some((f) => /mei/i.test(f.text || f.key))) {
    fail('Mei should remain after Kendra tombstone persist', storedAfterResurrect)
  }
  if (!(storedAfterResurrect.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))) {
    fail('tombstone disappeared after resurrection attempt', storedAfterResurrect)
  }
  void loadedAfterRemove

  const summaryBefore = await api(memoryCookie, '/api/user/last-session-summary')
  const summaryBeforeBody = parseJson(summaryBefore)
  if (!summaryBeforeBody?.hasSummary || !/Kendra/i.test(summaryBeforeBody.summary || '')) {
    fail('seeded last-session summary was not readable', summaryBeforeBody)
  }
  const storedSummary = await withClient(runtime, async (client) => {
    const row = await client.query(
      'SELECT last_session_summary, last_session_summary_rev FROM users WHERE id = $1',
      [users.memory.id],
    )
    return row.rows[0]
  })
  if (!storedSummary.last_session_summary) fail('last-session summary missing from users row')

  const cleared = await api(memoryCookie, '/api/user/last-session-summary', { method: 'DELETE' })
  const clearedBody = parseJson(cleared)
  const afterClear = await withClient(runtime, async (client) => {
    const row = await client.query(
      'SELECT last_session_summary, last_session_summary_rev FROM users WHERE id = $1',
      [users.memory.id],
    )
    return row.rows[0]
  })
  if (cleared.status !== 200 || clearedBody?.hasSummary || afterClear.last_session_summary) {
    fail('last-session summary was not cleared in API and database', { clearedBody, afterClear })
  }
  if (Number(afterClear.last_session_summary_rev) <= Number(storedSummary.last_session_summary_rev)) {
    fail('summary clear did not bump last_session_summary_rev', { storedSummary, afterClear })
  }

  const memoryOff = await api(memoryCookie, '/api/user/settings', {
    method: 'PATCH',
    body: { memory_enabled: false },
  })
  const offRow = await withClient(runtime, async (client) => {
    const row = await client.query(
      'SELECT memory_enabled, personalisation_enabled FROM users WHERE id = $1',
      [users.memory.id],
    )
    return row.rows[0]
  })
  const factsWhileOff = await withClient(runtime, (client) => loadProfile(client, users.memory.id))
  if (memoryOff.status !== 200 || offRow.memory_enabled !== false) {
    fail('memory-off did not persist', { status: memoryOff.status, offRow })
  }
  if (!(factsWhileOff.facts || []).some((f) => /mei/i.test(f.text || f.key))) {
    fail('turning memory off deleted stored facts; expected pause only', factsWhileOff)
  }

  const extraction = spawnSync(
    process.execPath,
    [path.join(__dirname, 'verify-memory-extraction.js'), users.memory.id, users.deleted.id],
    {
      cwd: path.join(__dirname, '..', '..', '..'),
      env: {
        ...process.env,
        DATABASE_URL: runtime.databaseUrl,
        DATA_ENCRYPTION_KEY: runtime.encryptionKey,
        DATABASE_SSL: 'false',
        PARLE_SYNTHETIC_LOCAL: '1',
        PARLE_REQUIRE_SYNTHETIC_DB: '1',
        PARLE_SESSION_END_STUB: '1',
        PARLE_RELATIONSHIP_LEARNING: '1',
        PARLE_SESSION_SUMMARY_GENERATE: 'on',
        PARLE_V2_TEST_STUB: '1',
        OPENAI_API_KEY: 'sk-not-used-p43b',
        NODE_ENV: 'development',
      },
      encoding: 'utf8',
    },
  )
  if (extraction.status !== 0) {
    fail('memory extraction child failed', {
      status: extraction.status,
      stdout: extraction.stdout,
      stderr: extraction.stderr,
    })
  }
  const extractionEvidence = JSON.parse(extraction.stdout)

  const memoryOn = await api(memoryCookie, '/api/user/settings', {
    method: 'PATCH',
    body: { memory_enabled: true },
  })
  const onRow = await withClient(runtime, async (client) => {
    const row = await client.query('SELECT memory_enabled FROM users WHERE id = $1', [users.memory.id])
    return row.rows[0]
  })
  if (memoryOn.status !== 200 || onRow.memory_enabled !== true) {
    fail('memory re-enable did not persist', { status: memoryOn.status, onRow })
  }

  const reset = await api(memoryCookie, '/api/user/parle-settings', {
    method: 'POST',
    body: { action: 'reset-preferences' },
  })
  const afterResetProfile = await withClient(runtime, (client) => loadProfile(client, users.memory.id))
  const afterResetPublic = parseJson(await api(memoryCookie, '/api/user/living-profile'))
  if (reset.status !== 200 || afterResetProfile !== null || publicHas(afterResetPublic, 'Mei')) {
    fail('living-profile reset did not clear stored profile', {
      status: reset.status,
      afterResetProfile,
      afterResetPublic,
    })
  }

  evidence.checks.memory = {
    seededFactsVisible: true,
    removedFact: 'Kendra',
    remainingFact: 'Mei',
    storedFactsAfterRemove: (afterRemove.facts || []).map((f) => f.text),
    tombstoneIds: (afterRemove.deletedKeys || []).map((item) => item.id || item),
    resurrectionBlocked: true,
    inMemoryMergeWouldProposeLegacyKey: (resurrected.facts || []).some((f) => f.key === 'person:kendra'),
    storedAfterResurrectionAttempt: (storedAfterResurrect.facts || []).map((f) => f.key),
    summaryCleared: true,
    summaryRevBefore: Number(storedSummary.last_session_summary_rev),
    summaryRevAfter: Number(afterClear.last_session_summary_rev),
    memoryOffPersisted: true,
    factsRetainedWhileMemoryOff: true,
    memoryReenabled: true,
    livingProfileRowDeletedOnReset: afterResetProfile === null,
    extraction: extractionEvidence,
  }

  const created = await api(deleteCookie, '/api/conversations', {
    method: 'POST',
    body: { modeId: 'cross' },
  })
  const createdBody = parseJson(created)
  const conversationId = createdBody?.conversation?.id
  if (created.status !== 201 || !conversationId) {
    fail('could not create conversation', { status: created.status, body: created.body.slice(0, 200) })
  }

  const sent = await api(deleteCookie, `/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: {
      text: 'Please remember that Jordan is my neighbour.',
      idempotencyKey: crypto.randomUUID(),
      modeId: 'cross',
    },
  })
  if (sent.status !== 200) fail('could not send into conversation', { status: sent.status, body: sent.body.slice(0, 200) })

  await withClient(runtime, (client) => persistProfile(client, users.deleted.id, seedProfile().profile))

  const beforeDelete = await withClient(runtime, async (client) => {
    const convo = await client.query('SELECT status FROM conversations WHERE id = $1', [conversationId])
    const messages = await client.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1',
      [conversationId],
    )
    return { status: convo.rows[0].status, messages: messages.rows[0].n }
  })

  const deleted = await api(deleteCookie, `/api/conversations/${conversationId}`, {
    method: 'PATCH',
    body: { status: 'deleted' },
  })
  if (deleted.status !== 200) fail('conversation delete failed', { status: deleted.status, body: deleted.body.slice(0, 200) })

  const afterDeleteDb = await withClient(runtime, async (client) => {
    const convo = await client.query('SELECT status FROM conversations WHERE id = $1', [conversationId])
    const messages = await client.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1',
      [conversationId],
    )
    const profile = await loadProfile(client, users.deleted.id)
    return {
      status: convo.rows[0]?.status || null,
      messages: messages.rows[0].n,
      rememberedFacts: (profile?.facts || []).map((f) => f.text),
    }
  })

  const reopen = await api(deleteCookie, `/api/conversations/${conversationId}`)
  const restore = await api(deleteCookie, `/api/conversations/${conversationId}`, {
    method: 'PATCH',
    body: { status: 'active' },
  })
  const sendAgain = await api(deleteCookie, `/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    body: {
      text: 'Can you reopen this deleted chat?',
      idempotencyKey: crypto.randomUUID(),
      modeId: 'cross',
    },
  })
  const listedActive = parseJson(await api(deleteCookie, '/api/conversations'))
  const listedDeletedQuery = parseJson(await api(deleteCookie, '/api/conversations?status=deleted'))
  const otherGet = await api(otherCookie, `/api/conversations/${conversationId}`)
  const sessionEnd = await api(deleteCookie, '/api/chat/session-end', {
    method: 'POST',
    body: { sessionId: crypto.randomUUID(), conversationId },
  })
  const sessionEndBody = parseJson(sessionEnd)
  const memoriesAfterDelete = parseJson(await api(deleteCookie, '/api/user/living-profile'))

  const inActiveList = (listedActive?.conversations || []).some((c) => c.id === conversationId)
  const inDeletedQuery = (listedDeletedQuery?.conversations || []).some((c) => c.id === conversationId)
  if (afterDeleteDb.status !== 'deleted' || afterDeleteDb.messages < 1) {
    fail('soft delete did not keep encrypted messages', afterDeleteDb)
  }
  if (reopen.status !== 404 || restore.status !== 404 || sendAgain.status !== 404) {
    fail('deleted conversation remained reachable', {
      reopen: reopen.status,
      restore: restore.status,
      sendAgain: sendAgain.status,
    })
  }
  if (inActiveList || inDeletedQuery) fail('deleted conversation still listed', { listedActive, listedDeletedQuery })
  if (otherGet.status !== 404) fail('other user could read deleted conversation', { status: otherGet.status })
  if (sessionEnd.status !== 200 || sessionEndBody?.skipped !== 'not_found') {
    fail('session-end did not skip deleted conversation', sessionEndBody)
  }
  if (!publicHas(memoriesAfterDelete, 'Kendra')) {
    fail('conversation delete unexpectedly removed previously stored memories', memoriesAfterDelete)
  }

  const accountDeleted = await api(deleteCookie, '/api/user/account', {
    method: 'DELETE',
    body: { confirm: 'DELETE MY ACCOUNT' },
  })
  const afterAccount = await withClient(runtime, async (client) => {
    const user = await client.query('SELECT id FROM users WHERE id = $1', [users.deleted.id])
    const convo = await client.query('SELECT id FROM conversations WHERE id = $1', [conversationId])
    const messages = await client.query(
      'SELECT COUNT(*)::int AS n FROM conversation_messages WHERE conversation_id = $1',
      [conversationId],
    )
    const profile = await client.query('SELECT user_id FROM user_living_profile WHERE user_id = $1', [
      users.deleted.id,
    ])
    return {
      user: user.rows[0] || null,
      conversation: convo.rows[0] || null,
      messages: messages.rows[0].n,
      profile: profile.rows[0] || null,
    }
  })
  if (accountDeleted.status !== 200) fail('account delete failed', { status: accountDeleted.status, body: accountDeleted.body })
  if (afterAccount.user || afterAccount.conversation || afterAccount.messages !== 0 || afterAccount.profile) {
    fail('account deletion left signed-in records, including soft-deleted conversation data', afterAccount)
  }

  evidence.checks.deletedConversation = {
    beforeDelete,
    afterDeleteDb,
    reopenStatus: reopen.status,
    restoreStatus: restore.status,
    sendAgainStatus: sendAgain.status,
    listed: false,
    otherUserStatus: otherGet.status,
    sessionEndSkipped: sessionEndBody?.skipped || null,
    memoriesRemainAfterConversationDelete: true,
    accountDeleteRemovedSoftDeletedRecords: true,
  }

  const guestToken = `p43b-guest-${stamp}`
  const guestText = 'My name is Avery Chen and my email is avery.chen@example.com'
  const guestRes = await request(ORIGIN, '/api/chat/guest-send', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp('198.51.100') },
    body: {
      text: guestText,
      modeId: 'cross',
      sessionToken: guestToken,
      messages: [],
    },
  })
  if (guestRes.status !== 200) fail('guest-send failed on isolated origin', { status: guestRes.status, body: guestRes.body.slice(0, 200) })

  const guestRows = await withClient(runtime, async (client) => {
    const columns = await client.query(
      `SELECT table_name, column_name
       FROM information_schema.columns
       WHERE table_name IN ('anonymous_sessions', 'anonymous_messages')
       ORDER BY table_name, ordinal_position`,
    )
    const session = await client.query('SELECT * FROM anonymous_sessions WHERE session_token = $1', [guestToken])
    const messages = await client.query(
      'SELECT role, content, training_content, training_eligible, mode_id, reply_kind FROM anonymous_messages WHERE session_token = $1 ORDER BY created_at',
      [guestToken],
    )
    return {
      columns: columns.rows,
      session: session.rows[0] || null,
      messages: messages.rows.map((row) => ({
        role: row.role,
        training_eligible: row.training_eligible,
        mode_id: row.mode_id,
        reply_kind: row.reply_kind,
        content: decrypt(row.content),
        training_content: row.training_content ? decrypt(row.training_content) : null,
      })),
    }
  })
  const userGuest = guestRows.messages.find((row) => row.role === 'user')
  if (!guestRows.session || !userGuest) fail('guest server records were not stored', guestRows)
  if (!/\[email\]/.test(userGuest.content) || /avery\.chen@example.com/i.test(userGuest.content)) {
    fail('guest record did not scrub email', userGuest)
  }
  if (!/Avery Chen/.test(userGuest.content)) fail('guest record unexpectedly removed a personal name', userGuest)
  const expiryColumns = guestRows.columns.filter((col) => /expir|ttl|retain|purge|delete_after/i.test(col.column_name))
  evidence.checks.guest = {
    guestSendStatus: guestRes.status,
    session: {
      session_token: guestRows.session.session_token,
      mode_used: guestRows.session.mode_used,
      message_count: guestRows.session.message_count,
      training_eligible: guestRows.session.training_eligible,
    },
    storedUserText: userGuest.content,
    storedAssistant: Boolean(guestRows.messages.find((row) => row.role === 'assistant')),
    trainingEligible: userGuest.training_eligible,
    expiryColumns,
    columns: guestRows.columns,
  }

  await withClient(runtime, async (client) => {
    await client.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[users.memory.id, users.other.id]])
  })

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`)
  try {
    await require('../../../lib/db').pool.end()
  } catch {
    /* ignore */
  }
}

main().catch((error) => {
  console.error(error.message)
  if (error.extra) console.error(JSON.stringify(error.extra, null, 2).slice(0, 2000))
  process.exit(1)
})

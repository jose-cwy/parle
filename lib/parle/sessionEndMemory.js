const db = require('../db')
const { encrypt, decrypt, isEncrypted } = require('../security/encryption')
const { openaiChatComplete } = require('../openai')
const { SESSION_SUMMARY_PROMPT } = require('./prompts')
const { getOrCreateProfile, updateProfileAfterSession } = require('./preferences')
const { updateLivingProfileAfterSession } = require('./livingProfile')
const { getRecentReplyFeedback } = require('./feedbackDb')
const { formatOwnedTranscript } = require('./sessionTranscript')
const {
  loadConversationSnapshot,
  lockAndVerifyConversationFingerprint,
} = require('./memoryLifecycle')
const { isProductionEnv } = require('./devRuntime')

const UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

const P32_MAX_LIVE_CALLS = 20
const P33_MAX_LIVE_CALLS = 30
const P33B_MAX_LIVE_CALLS = 12
const P32_MAX_LIVE_USD = 5
const P33_MAX_LIVE_USD = 5
const P33B_MAX_LIVE_USD = 5
const ESTIMATE_USD_PER_CALL = 0.004

function isUuid(value) {
  return UUID_RE.test(String(value || ''))
}

function sessionEndStubEnabled(env = process.env) {
  if (isProductionEnv(env)) return false
  const raw = String(env.PARLE_SESSION_END_STUB || '').trim().toLowerCase()
  return raw === '1' || raw === 'on' || raw === 'true'
}

function stubComplete({ messages } = {}) {
  const system = String(messages?.[0]?.content || '')
  const user = String(messages?.[1]?.content || messages?.[messages.length - 1]?.content || '')
  if (/Extract ONLY (what the user explicitly said|information the user explicitly stated)/i.test(system)) {
    const people = []
    const named = user.match(/\b([A-Z][a-z]+(?:\s+[A-Z][a-z]+)?)\b/g) || []
    for (const name of named) {
      if (!/^(User|Assistant)$/i.test(name)) people.push(name)
    }
    const unique = [...new Set(people)].slice(0, 6)
    return JSON.stringify({
      people: unique,
      stage: null,
      timeline: null,
      direction: null,
      patterns: [],
      contradictedKeys: [],
    })
  }
  return `V2 session summary from persisted history:\n${user.slice(0, 800)}`
}

function createSessionEndBudget({ maxCalls = P33_MAX_LIVE_CALLS, maxUsd = P33_MAX_LIVE_USD } = {}) {
  const envCalls = Number(process.env.PARLE_SESSION_END_MAX_CALLS)
  const envUsd = Number(process.env.PARLE_SESSION_END_MAX_USD)
  if (Number.isFinite(envCalls) && envCalls > 0) maxCalls = envCalls
  if (Number.isFinite(envUsd) && envUsd > 0) maxUsd = envUsd
  const stats = {
    calls: 0,
    estimatedUsd: 0,
    latenciesMs: [],
  }
  function wrap(completeFn) {
    return async (opts) => {
      if (stats.calls >= maxCalls) {
        const error = new Error('session_end_budget_calls')
        error.code = 'session_end_budget_calls'
        throw error
      }
      if (stats.estimatedUsd + ESTIMATE_USD_PER_CALL > maxUsd) {
        const error = new Error('session_end_budget_usd')
        error.code = 'session_end_budget_usd'
        throw error
      }
      const started = Date.now()
      try {
        return await completeFn(opts)
      } finally {
        stats.calls += 1
        stats.estimatedUsd += ESTIMATE_USD_PER_CALL
        stats.latenciesMs.push(Date.now() - started)
      }
    }
  }
  return { wrap, stats }
}

function resolveCompleteFn({ completeFn, env = process.env } = {}) {
  if (typeof completeFn === 'function') return completeFn
  if (sessionEndStubEnabled(env)) return stubComplete
  return openaiChatComplete
}

function decryptOwnedMessage(row) {
  const stored = row?.text_enc
  const text = decrypt(stored)
  if (isEncrypted(stored) && !String(text || '').trim()) {
    const error = new Error('decrypt_failed')
    error.code = 'decrypt_failed'
    throw error
  }
  return {
    id: row.id,
    role: row.role,
    text: String(text || ''),
    seq: Number(row.seq),
    created_at: row.created_at,
  }
}

async function loadOwnedSessionMessages(userId, conversationId) {
  if (!isUuid(userId) || !isUuid(conversationId)) {
    return { ok: false, reason: 'invalid_id', messages: [], conversation: null, fingerprint: null }
  }

  const snapshot = await loadConversationSnapshot(userId, conversationId)
  if (!snapshot.ok) {
    return {
      ok: false,
      reason: snapshot.reason,
      messages: [],
      conversation: snapshot.conversation,
      fingerprint: snapshot.fingerprint,
    }
  }

  let decrypted
  try {
    decrypted = (snapshot.encryptedRows || []).map(decryptOwnedMessage)
  } catch (error) {
    if (error?.code === 'decrypt_failed') {
      return {
        ok: false,
        reason: 'decrypt_failed',
        messages: [],
        conversation: snapshot.conversation,
        fingerprint: snapshot.fingerprint,
      }
    }
    throw error
  }

  const usable = decrypted.filter((row) => row.text.trim())
  if (!usable.length) {
    return {
      ok: false,
      reason: 'empty',
      messages: [],
      conversation: snapshot.conversation,
      fingerprint: snapshot.fingerprint,
    }
  }

  return {
    ok: true,
    reason: null,
    messages: usable,
    conversation: snapshot.conversation,
    lastMessageAt: snapshot.conversation.last_message_at,
    fingerprint: snapshot.fingerprint,
  }
}

async function claimSessionEnd(userId, sessionId) {
  const inserted = await db.query(
    `INSERT INTO session_signals (session_id, user_id, training_eligible)
     VALUES ($1, $2, TRUE)
     ON CONFLICT (session_id) DO NOTHING
     RETURNING session_id, created_at`,
    [sessionId, userId],
  )
  if (!inserted.rows[0]) return { duplicate: true, createdAt: null }
  return { duplicate: false, createdAt: inserted.rows[0].created_at }
}

async function updateSessionSignalMetrics(userId, sessionId, body) {
  await db.query(
    `UPDATE session_signals SET
       message_count = $3,
       user_avg_message_length = $4,
       avg_reply_gap_seconds = $5,
       mode_switches = $6,
       final_mode = $7,
       silence_after_response_count = $8,
       repeat_sentiment_detected = $9,
       session_length_minutes = $10,
       training_eligible = TRUE
     WHERE session_id = $1 AND user_id = $2`,
    [
      sessionId,
      userId,
      body.message_count || 0,
      body.user_avg_message_length || 0,
      body.avg_reply_gap_seconds || 0,
      body.mode_switches || 0,
      body.final_mode || null,
      body.silence_after_response_count || 0,
      Boolean(body.repeat_sentiment_detected),
      body.session_length_minutes || 0,
    ],
  )
}

function lockKeys(userId, conversationId) {
  return [String(userId), String(conversationId || userId)]
}

async function withConversationLock(userId, conversationId, fn) {
  const client = await db.pool.connect()
  const [a, b] = lockKeys(userId, conversationId)
  try {
    const locked = await client.query(
      `SELECT pg_try_advisory_lock(hashtext($1::text), hashtext($2::text)) AS ok`,
      [a, b],
    )
    if (!locked.rows[0]?.ok) {
      return { skipped: 'in_flight' }
    }
    try {
      return await fn(client)
    } finally {
      await client.query(
        `SELECT pg_advisory_unlock(hashtext($1::text), hashtext($2::text))`,
        [a, b],
      )
    }
  } finally {
    client.release()
  }
}

async function latestClaimedSessionId(userId) {
  const result = await db.query(
    `SELECT session_id
     FROM session_signals
     WHERE user_id = $1
     ORDER BY created_at DESC, session_id DESC
     LIMIT 1`,
    [userId],
  )
  return result.rows[0]?.session_id || null
}

async function persistSummaryIfCurrent({
  userId,
  sessionId,
  conversationId,
  summaryPlain,
  startSummaryRev,
  startMemoryGeneration,
  conversationFingerprint,
}) {
  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [String(userId)])

    const settings = await client.query(
      `SELECT memory_enabled, personalisation_enabled, last_session_summary,
              COALESCE(last_session_summary_rev, 0)::int AS last_session_summary_rev,
              COALESCE(memory_generation, 0)::int AS memory_generation
       FROM users WHERE id = $1 FOR UPDATE`,
      [userId],
    )
    const row = settings.rows[0]
    if (!row || !row.memory_enabled) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'memory_disabled' }
    }
    if (Number(row.memory_generation) !== Number(startMemoryGeneration)) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'stale_generation' }
    }
    if (Number(row.last_session_summary_rev) !== Number(startSummaryRev)) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'stale_rev' }
    }

    const latest = await client.query(
      `SELECT session_id FROM session_signals
       WHERE user_id = $1
       ORDER BY created_at DESC, session_id DESC
       LIMIT 1`,
      [userId],
    )
    if (latest.rows[0]?.session_id && String(latest.rows[0].session_id) !== String(sessionId)) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'stale_session' }
    }

    const conv = await client.query(
      `SELECT id, user_id, status, last_message_at, origin
       FROM conversations
       WHERE id = $1 AND user_id = $2`,
      [conversationId, userId],
    )
    if (!conv.rows[0] || conv.rows[0].status === 'deleted') {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'not_found' }
    }

    try {
      const pending = await client.query(
        `SELECT 1 FROM conversation_requests
         WHERE user_id = $1 AND conversation_id = $2
           AND status = 'streaming'
           AND lease_expires_at > now()
         LIMIT 1`,
        [userId, conversationId],
      )
      if (pending.rows[0]) {
        await client.query('ROLLBACK')
        return { wrote: false, reason: 'pending_generation' }
      }
    } catch (error) {
      if (error?.code !== '42P01' && error?.code !== '42703') throw error
    }

    const snap = await lockAndVerifyConversationFingerprint(
      client,
      userId,
      conversationId,
      conversationFingerprint,
    )
    if (!snap.ok) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: snap.reason || 'conversation_changed' }
    }

    const plain = String(summaryPlain || '').trim()
    if (!plain) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'empty_summary' }
    }

    await client.query(
      `UPDATE users
       SET last_session_summary = $1,
           last_session_summary_rev = last_session_summary_rev + 1,
           updated_at = clock_timestamp()
       WHERE id = $2`,
      [encrypt(plain), userId],
    )
    await client.query('COMMIT')
    return { wrote: true, reason: null }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  } finally {
    client.release()
  }
}

/**
 * Transcript-backed relationship extraction runs only when memory_enabled.
 * Personalisation still updates style knobs from session signals without
 * conversation content. This matches inject policy (situation/people facts
 * are not used when conversation recall is off) and the "Remember my
 * conversations" copy. It does not collect relationship facts under memory-off.
 */
async function runSessionEnd({ userId, body = {}, completeFn, env = process.env, budget } = {}) {
  if (!isUuid(userId)) {
    const error = new Error('unauthorized')
    error.statusCode = 401
    throw error
  }

  const sessionId = body.sessionId
  if (!isUuid(sessionId)) {
    const error = new Error('Missing sessionId')
    error.statusCode = 400
    throw error
  }

  void body.transcript
  void body.userId
  void body.accountId

  const conversationId = isUuid(body.conversationId) ? String(body.conversationId) : null

  const userRow = await db.query(
    `SELECT memory_enabled, personalisation_enabled, last_session_summary,
            COALESCE(last_session_summary_rev, 0)::int AS last_session_summary_rev,
            COALESCE(memory_generation, 0)::int AS memory_generation
     FROM users WHERE id = $1`,
    [userId],
  )
  if (!userRow.rows[0]) {
    const error = new Error('unauthorized')
    error.statusCode = 401
    throw error
  }
  const userSettings = userRow.rows[0]
  const startSummaryRev = Number(userSettings.last_session_summary_rev || 0)
  const startMemoryGeneration = Number(userSettings.memory_generation || 0)
  let personalisationEnabled = Boolean(userSettings.personalisation_enabled)
  let memoryEnabled = Boolean(userSettings.memory_enabled)
  const trainingEligible = true

  let claimed
  try {
    claimed = await claimSessionEnd(userId, sessionId)
  } catch (error) {
    if (error?.code !== '42P01' && error?.code !== '42703') throw error
    claimed = { duplicate: false, createdAt: null }
  }

  if (claimed.duplicate) {
    return { ok: true, skipped: 'duplicate_session', budget: budget?.stats || null }
  }

  if (personalisationEnabled) {
    try {
      await updateSessionSignalMetrics(userId, sessionId, body)
    } catch (error) {
      if (error?.code !== '42P01' && error?.code !== '42703') throw error
    }
    try {
      await updateProfileAfterSession(userId, {
        message_count: body.message_count,
        user_avg_message_length: body.user_avg_message_length,
        avg_reply_gap_seconds: body.avg_reply_gap_seconds,
        mode_switches: body.mode_switches,
        starting_mode: body.starting_mode,
        final_mode: body.final_mode,
        repeat_sentiment_detected: body.repeat_sentiment_detected,
      })
    } catch (error) {
      console.error('session_preference_update_error', error)
    }
  } else {
    try {
      await db.query(
        `UPDATE session_signals SET training_eligible = $3 WHERE session_id = $1 AND user_id = $2`,
        [sessionId, userId, trainingEligible],
      )
    } catch (error) {
      if (error?.code !== '42P01' && error?.code !== '42703') throw error
    }
  }

  if (!memoryEnabled) {
    return {
      ok: true,
      skipped: personalisationEnabled ? 'memory_off' : 'settings_off',
      budget: budget?.stats || null,
    }
  }

  if (!conversationId) {
    return { ok: true, skipped: 'missing_conversation', budget: budget?.stats || null }
  }

  const lockResult = await withConversationLock(userId, conversationId, async () => {
    const loaded = await loadOwnedSessionMessages(userId, conversationId)
    if (!loaded.ok) {
      return { ok: true, skipped: loaded.reason }
    }
    const conversationFingerprint = loaded.fingerprint

    const sessionTranscript = formatOwnedTranscript(loaded.messages)
    if (!sessionTranscript.trim()) {
      return { ok: true, skipped: 'empty' }
    }

    const refreshed = await db.query(
      `SELECT memory_enabled, personalisation_enabled
       FROM users WHERE id = $1`,
      [userId],
    )
    memoryEnabled = Boolean(refreshed.rows[0]?.memory_enabled)
    personalisationEnabled = Boolean(refreshed.rows[0]?.personalisation_enabled)

    const complete = (budget?.wrap || ((fn) => fn))(resolveCompleteFn({ completeFn, env }))

    const { conservativeMemoryEnabled, relationshipLearningEnabled, lastSessionSummaryGenerateEnabled } =
      require('./relationshipLearning')
    const { isProductionEnv } = require('./devRuntime')
    const extractRelationshipFacts = Boolean(
      memoryEnabled &&
        personalisationEnabled &&
        (conservativeMemoryEnabled() || (isProductionEnv() && relationshipLearningEnabled())),
    )
    if (personalisationEnabled) {
      try {
        const knobs = await getOrCreateProfile(userId)
        const feedbackRows = await getRecentReplyFeedback({ userId, limit: 6 }).catch(() => [])
        await updateLivingProfileAfterSession(userId, {
          signals: {
            user_avg_message_length: body.user_avg_message_length,
            final_mode: body.final_mode,
            repeat_sentiment_detected: body.repeat_sentiment_detected,
            preferred_response_length: knobs.preferred_response_length,
            preferred_tone: knobs.preferred_tone,
            responds_well_to_questions: knobs.responds_well_to_questions,
            prefers_validation_over_advice: knobs.prefers_validation_over_advice,
          },
          transcript: extractRelationshipFacts ? sessionTranscript.slice(0, 4000) : '',
          extractRelationshipFacts,
          hour: new Date().getHours(),
          feedbackRows,
          completeFn: complete,
          conversationId,
          startMemoryGeneration,
          conversationFingerprint,
        })
      } catch (error) {
        if (error?.code === 'decrypt_failed') {
          return { ok: true, skipped: 'decrypt_failed' }
        }
        console.error('session_living_profile_error', error)
      }
    }

    if (memoryEnabled && sessionTranscript.trim() && lastSessionSummaryGenerateEnabled()) {
      let summary = ''
      try {
        summary = await complete({
          messages: [
            { role: 'system', content: SESSION_SUMMARY_PROMPT },
            { role: 'user', content: sessionTranscript.slice(0, 6000) },
          ],
          temperature: 0.4,
        })
      } catch (error) {
        if (error?.code === 'session_end_budget_calls' || error?.code === 'session_end_budget_usd') {
          throw error
        }
        console.error('session_summary_error', error)
        return { ok: true, skipped: 'provider_failure' }
      }

      const latest = await latestClaimedSessionId(userId)
      if (latest && String(latest) !== String(sessionId)) {
        return { ok: true, skipped: 'stale_session' }
      }

      const wrote = await persistSummaryIfCurrent({
        userId,
        sessionId,
        conversationId,
        summaryPlain: summary,
        startSummaryRev,
        startMemoryGeneration,
        conversationFingerprint,
      })
      if (!wrote.wrote) {
        return { ok: true, skipped: wrote.reason || 'summary_skipped' }
      }
    }

    return { ok: true, skipped: null, transcriptChars: sessionTranscript.length }
  })

  if (lockResult?.skipped === 'in_flight') {
    return { ok: true, skipped: 'in_flight', budget: budget?.stats || null }
  }
  return { ...lockResult, budget: budget?.stats || null }
}

module.exports = {
  P32_MAX_LIVE_CALLS,
  P33_MAX_LIVE_CALLS,
  P33B_MAX_LIVE_CALLS,
  P32_MAX_LIVE_USD,
  P33_MAX_LIVE_USD,
  P33B_MAX_LIVE_USD,
  isUuid,
  stubComplete,
  sessionEndStubEnabled,
  createSessionEndBudget,
  loadOwnedSessionMessages,
  persistSummaryIfCurrent,
  runSessionEnd,
  formatOwnedTranscript,
}

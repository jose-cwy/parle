const db = require('../db')
const { fingerprintConversation, SESSION_END_MESSAGE_LIMIT } = require('./sessionTranscript')

async function loadMemoryLifecycle(userId) {
  if (!userId) return null
  const result = await db.query(
    `SELECT memory_enabled, personalisation_enabled,
            COALESCE(memory_generation, 0)::int AS memory_generation,
            COALESCE(last_session_summary_rev, 0)::int AS last_session_summary_rev,
            last_session_summary
     FROM users WHERE id = $1`,
    [userId],
  )
  return result.rows[0] || null
}

async function bumpMemoryGeneration(userId) {
  if (!userId) return
  await db.query(
    `UPDATE users
     SET memory_generation = COALESCE(memory_generation, 0) + 1,
         updated_at = clock_timestamp()
     WHERE id = $1`,
    [userId],
  )
}

async function loadConversationSnapshot(userId, conversationId) {
  if (!userId || !conversationId) {
    return { ok: false, reason: 'invalid_id', fingerprint: null, conversation: null, encryptedRows: [] }
  }
  const owned = await db.query(
    `SELECT id, user_id, status, last_message_at, origin
     FROM conversations
     WHERE id = $1 AND user_id = $2`,
    [conversationId, userId],
  )
  const conversation = owned.rows[0] || null
  if (!conversation) {
    return { ok: false, reason: 'not_found', fingerprint: null, conversation: null, encryptedRows: [] }
  }
  if (conversation.status === 'deleted') {
    return { ok: false, reason: 'not_found', fingerprint: null, conversation, encryptedRows: [] }
  }
  if (!['active', 'archived'].includes(conversation.status)) {
    return { ok: false, reason: 'not_found', fingerprint: null, conversation, encryptedRows: [] }
  }

  try {
    const pending = await db.query(
      `SELECT status, lease_expires_at
       FROM conversation_requests
       WHERE user_id = $1 AND conversation_id = $2
         AND status = 'streaming'
         AND lease_expires_at > now()
       LIMIT 1`,
      [userId, conversationId],
    )
    if (pending.rows[0]) {
      return {
        ok: false,
        reason: 'pending_generation',
        fingerprint: null,
        conversation,
        encryptedRows: [],
      }
    }
  } catch (error) {
    if (error?.code !== '42P01' && error?.code !== '42703') throw error
  }

  const result = await db.query(
    `SELECT id, role, text_enc, seq, created_at
     FROM conversation_messages
     WHERE conversation_id = $1 AND user_id = $2
       AND role IN ('user', 'assistant')
     ORDER BY seq DESC, id DESC
     LIMIT $3`,
    [conversationId, userId, SESSION_END_MESSAGE_LIMIT],
  )
  const encryptedRows = [...(result.rows || [])].reverse()
  if (!encryptedRows.length) {
    return { ok: false, reason: 'empty', fingerprint: null, conversation, encryptedRows: [] }
  }
  const fingerprint = fingerprintConversation({ conversation, encryptedMessages: encryptedRows })
  return { ok: true, reason: null, fingerprint, conversation, encryptedRows }
}

async function conversationSnapshotUnchanged(userId, conversationId, expectedFingerprint) {
  const now = await loadConversationSnapshot(userId, conversationId)
  if (!now.ok) return now
  if (String(now.fingerprint) !== String(expectedFingerprint || '')) {
    return { ok: false, reason: 'conversation_changed', fingerprint: now.fingerprint, conversation: now.conversation }
  }
  return now
}

async function lockConversationFingerprintTx(client, conversationId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))', [
    String(conversationId),
    'conversation-fp',
  ])
}

async function lockAndVerifyConversationFingerprint(client, userId, conversationId, expectedFingerprint) {
  await lockConversationFingerprintTx(client, conversationId)
  const conv = await client.query(
    `SELECT id, user_id, status, origin
     FROM conversations
     WHERE id = $1 AND user_id = $2
     FOR UPDATE`,
    [conversationId, userId],
  )
  if (!conv.rows[0] || conv.rows[0].status === 'deleted') {
    return { ok: false, reason: 'not_found' }
  }
  try {
    const pending = await client.query(
      `SELECT 1 FROM conversation_requests
       WHERE user_id = $1 AND conversation_id = $2
         AND status = 'streaming'
         AND lease_expires_at > now()
       LIMIT 1
       FOR SHARE`,
      [userId, conversationId],
    )
    if (pending.rows[0]) return { ok: false, reason: 'pending_generation' }
  } catch (error) {
    if (error?.code !== '42P01' && error?.code !== '42703') throw error
  }
  const messages = await client.query(
    `SELECT id, role, text_enc, seq
     FROM conversation_messages
     WHERE conversation_id = $1 AND user_id = $2
       AND role IN ('user', 'assistant')
     ORDER BY seq DESC, id DESC
     LIMIT $3
     FOR SHARE`,
    [conversationId, userId, SESSION_END_MESSAGE_LIMIT],
  )
  const encryptedMessages = [...(messages.rows || [])].reverse()
  const fingerprint = fingerprintConversation({
    conversation: conv.rows[0],
    encryptedMessages,
  })
  if (String(fingerprint) !== String(expectedFingerprint || '')) {
    return { ok: false, reason: 'conversation_changed', fingerprint }
  }
  return { ok: true, reason: null, fingerprint }
}

module.exports = {
  loadMemoryLifecycle,
  bumpMemoryGeneration,
  loadConversationSnapshot,
  conversationSnapshotUnchanged,
  lockConversationFingerprintTx,
  lockAndVerifyConversationFingerprint,
}

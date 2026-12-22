const db = require('../db')
const { decrypt } = require('../security/encryption')
const { scrubPII } = require('./scrubPII')
const { logGuestTrainingExchange } = require('./guestTrainingDb')
const { insertChatMessage, getRecentChatMessages } = require('../chatMemoryDb')

function normalizeText(value) {
  return String(value || '').trim()
}

function userTextMatches(stored, incoming) {
  const left = normalizeText(stored)
  const right = normalizeText(incoming)
  if (!left || !right) return false
  return left === right || left === normalizeText(scrubPII(right))
}

function assistantTextMatches(stored, safetyReply) {
  const left = normalizeText(stored)
  const right = normalizeText(safetyReply)
  if (!left || !right) return false
  return left === right || left === normalizeText(scrubPII(right))
}

function isDuplicateCrisisTurn(messages, userText, safetyReply) {
  const rows = Array.isArray(messages) ? messages : []
  if (!rows.length) return false
  const last = rows[rows.length - 1]
  if (rows.length >= 2) {
    const prev = rows[rows.length - 2]
    if (
      prev?.role === 'user'
      && last?.role === 'assistant'
      && userTextMatches(prev.text, userText)
      && assistantTextMatches(last.text, safetyReply)
    ) {
      return true
    }
  }
  return last?.role === 'user' && userTextMatches(last.text, userText)
}

async function withCrisisLock(namespace, key, fn) {
  const client = await db.pool.connect()
  const lockNs = String(namespace || 'crisis')
  const lockKey = String(key || '')
  try {
    await client.query('SELECT pg_advisory_lock(hashtext($1::text), hashtext($2::text))', [lockNs, lockKey])
    return await fn()
  } finally {
    try {
      await client.query('SELECT pg_advisory_unlock(hashtext($1::text), hashtext($2::text))', [lockNs, lockKey])
    } catch {
      /* ignore unlock failure after disconnect */
    }
    client.release()
  }
}

async function loadLastGuestMessages(sessionToken, limit = 2) {
  const token = String(sessionToken || '').trim()
  if (!token) return []
  const result = await db.query(
    `SELECT role, content
     FROM anonymous_messages
     WHERE session_token = $1
     ORDER BY created_at DESC, ctid DESC
     LIMIT $2`,
    [token, limit],
  )
  return (result.rows || [])
    .map((row) => ({
      role: row.role,
      text: decrypt(row.content),
    }))
    .reverse()
}

async function persistGuestCrisisOnce({
  sessionToken,
  modeId,
  userText,
  assistantText,
}) {
  if (!sessionToken) return { persisted: false, duplicate: false }
  return withCrisisLock('guest-crisis', sessionToken, async () => {
    const recent = await loadLastGuestMessages(sessionToken, 2)
    if (isDuplicateCrisisTurn(recent, userText, assistantText)) {
      return { persisted: false, duplicate: true }
    }
    await logGuestTrainingExchange({
      sessionToken,
      modeId,
      userText,
      assistantText,
      replyKind: 'safety',
    })
    return { persisted: true, duplicate: false }
  })
}

async function persistLegacyCrisisOnce({
  userId,
  userText,
  assistantText,
}) {
  if (!userId) return { persisted: false, duplicate: false }
  return withCrisisLock('legacy-crisis', userId, async () => {
    const recent = await getRecentChatMessages(userId, 2)
    if (isDuplicateCrisisTurn(recent, userText, assistantText)) {
      return { persisted: false, duplicate: true }
    }
    await insertChatMessage(userId, 'user', userText)
    await insertChatMessage(userId, 'assistant', assistantText)
    return { persisted: true, duplicate: false }
  })
}

async function loadLastConversationMessages(client, userId, conversationId, limit = 2) {
  const result = await client.query(
    `SELECT role, text_enc
     FROM conversation_messages
     WHERE conversation_id = $1 AND user_id = $2
     ORDER BY seq DESC
     LIMIT $3`,
    [conversationId, userId, limit],
  )
  return (result.rows || [])
    .map((row) => ({
      role: row.role,
      text: decrypt(row.text_enc),
    }))
    .reverse()
}

module.exports = {
  isDuplicateCrisisTurn,
  persistGuestCrisisOnce,
  persistLegacyCrisisOnce,
  loadLastConversationMessages,
}

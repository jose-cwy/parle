const crypto = require('crypto')
const db = require('../db')
const { encrypt } = require('../security/encryption')
const { getClientIp } = require('../security/rateLimit')
const { hashIP } = require('../usageTracking')
const { scrubPII } = require('./scrubPII')
const { getModeLabel } = require('./modes')

async function ensureGuestTrainingSchema() {
  // Schema is repository-managed. Ordinary guest requests must not CREATE or ALTER tables.
  return true
}

function resolveGuestSessionToken(req, clientToken) {
  const trimmed = String(clientToken || '').trim().slice(0, 128)
  if (trimmed) return trimmed

  const ip = getClientIp(req)
  const ua = String(req.headers['user-agent'] || 'unknown').slice(0, 120)
  const digest = crypto
    .createHash('sha256')
    .update(`${hashIP(ip)}:${ua}`)
    .digest('hex')
    .slice(0, 32)
  return `guest-${digest}`
}

function buildTrainingPayload(text) {
  const scrubbed = scrubPII(String(text || ''))
  if (!scrubbed.trim()) return null

  try {
    const encrypted = encrypt(scrubbed)
    return { encryptedContent: encrypted, trainingContent: encrypted }
  } catch (error) {
    console.error('guest_training_encrypt_error', error)
    return null
  }
}

async function ensureGuestSession(sessionToken, modeId) {
  const token = String(sessionToken || '').trim()
  if (!token || token.length > 128) return false

  const modeUsed = getModeLabel(modeId) || String(modeId || 'cross')

  await db.query(
    `INSERT INTO anonymous_sessions (session_token, mode_used, message_count, training_eligible)
     VALUES ($1, $2, 0, TRUE)
     ON CONFLICT (session_token) DO UPDATE SET
       mode_used = COALESCE(EXCLUDED.mode_used, anonymous_sessions.mode_used),
       training_eligible = TRUE`,
    [token, modeUsed],
  )
  return true
}

async function logGuestTrainingMessage({
  sessionToken,
  role,
  text,
  modeId,
  replyKind = 'normal',
}) {
  const token = String(sessionToken || '').trim()
  if (!token || token.length > 128) return false

  const safeRole = role === 'assistant' ? 'assistant' : 'user'
  const payload = buildTrainingPayload(text)
  if (!payload) return false

  const { encryptedContent, trainingContent } = payload

  const safeModeId = String(modeId || 'cross').slice(0, 64)
  const safeReplyKind = String(replyKind || 'normal').slice(0, 16)

  try {
    await ensureGuestTrainingSchema()
    await ensureGuestSession(token, safeModeId)
    await db.query(
      `INSERT INTO anonymous_messages
        (session_token, role, content, mode_id, training_eligible, reply_kind, training_content)
       VALUES ($1, $2, $3, $4, TRUE, $5, $6)`,
      [token, safeRole, encryptedContent, safeModeId, safeReplyKind, trainingContent],
    )
    await db.query(
      `UPDATE anonymous_sessions
       SET message_count = message_count + 1,
           mode_used = COALESCE($2, mode_used),
           training_eligible = TRUE
       WHERE session_token = $1`,
      [token, getModeLabel(safeModeId) || null],
    )
    return true
  } catch (error) {
    if (error?.code === '42P01') return false
    console.error('guest_training_log_error', error)
    return false
  }
}

async function logGuestTrainingExchange({
  sessionToken,
  modeId,
  userText,
  assistantText,
  replyKind = 'normal',
}) {
  if (!sessionToken) return false

  await logGuestTrainingMessage({
    sessionToken,
    role: 'user',
    text: userText,
    modeId,
    replyKind,
  })

  if (assistantText) {
    await logGuestTrainingMessage({
      sessionToken,
      role: 'assistant',
      text: assistantText,
      modeId,
      replyKind,
    })
  }

  return true
}

module.exports = {
  ensureGuestTrainingSchema,
  resolveGuestSessionToken,
  logGuestTrainingMessage,
  logGuestTrainingExchange,
}

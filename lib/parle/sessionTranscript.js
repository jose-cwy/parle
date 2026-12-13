const crypto = require('crypto')

const SESSION_END_MESSAGE_LIMIT = 40
const SESSION_END_CHARS_PER_MESSAGE = 800

/**
 * Client message_count is untrusted. V2 session-end must not use it to choose
 * rows. Prefer formatOwnedTranscript on server-owned, already-bounded messages.
 *
 * Kept for unit tests of the old cap behaviour only.
 */
function selectSessionEndRows(rows, {
  messageCount,
  maxMessages = SESSION_END_MESSAGE_LIMIT,
} = {}) {
  const list = Array.isArray(rows) ? rows : []
  const cap = Number(messageCount)
  if (!Number.isFinite(cap) || cap <= 0) return []
  const limit = Math.min(maxMessages, Math.floor(cap), list.length)
  if (limit <= 0) return []
  return list.slice(-limit)
}

function formatSessionTranscript(rows, {
  maxMessages = SESSION_END_MESSAGE_LIMIT,
  maxCharsPerMessage = SESSION_END_CHARS_PER_MESSAGE,
} = {}) {
  const bounded = selectSessionEndRows(rows, {
    messageCount: maxMessages,
    maxMessages,
  })
  return formatOwnedTranscript(bounded, { maxCharsPerMessage })
}

function formatOwnedTranscript(rows, {
  maxCharsPerMessage = SESSION_END_CHARS_PER_MESSAGE,
} = {}) {
  return (Array.isArray(rows) ? rows : [])
    .map((m) => {
      const text = String(m?.text || '').slice(0, maxCharsPerMessage)
      if (!text.trim()) return ''
      const role = m?.role === 'user' ? 'User' : 'Assistant'
      return `${role}: ${text}`
    })
    .filter(Boolean)
    .join('\n')
}

function fingerprintConversation({ conversation, encryptedMessages } = {}) {
  const conv = conversation || {}
  const rows = Array.isArray(encryptedMessages) ? encryptedMessages : []
  const ordered = [...rows].sort((a, b) => {
    const seq = Number(a.seq) - Number(b.seq)
    if (seq !== 0) return seq
    return String(a.id || '').localeCompare(String(b.id || ''))
  })
  const body = [
    `id:${conv.id || ''}`,
    `user:${conv.user_id || ''}`,
    `status:${conv.status || ''}`,
    ...ordered.map((row) => `${row.seq}:${row.role}:${row.text_enc || ''}`),
  ].join('\n')
  return crypto.createHash('sha256').update(body, 'utf8').digest('hex')
}

module.exports = {
  SESSION_END_MESSAGE_LIMIT,
  SESSION_END_CHARS_PER_MESSAGE,
  selectSessionEndRows,
  formatSessionTranscript,
  formatOwnedTranscript,
  fingerprintConversation,
}

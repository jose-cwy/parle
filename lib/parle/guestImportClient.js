const PROMPT_KEY = 'parle.guest.import.prompt.v1'

function readPromptState() {
  if (typeof window === 'undefined') return {}
  try {
    const parsed = JSON.parse(window.localStorage.getItem(PROMPT_KEY) || '{}')
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return {}
  }
}

function writePromptState(next) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(PROMPT_KEY, JSON.stringify(next))
  } catch {
    /* ignore */
  }
}

function promptRecord(userId) {
  const all = readPromptState()
  return all[String(userId)] || null
}

function markPrompt(userId, patch) {
  const all = readPromptState()
  const key = String(userId)
  all[key] = { ...(all[key] || {}), ...patch, at: Date.now() }
  writePromptState(all)
  return all[key]
}

function eligibleGuestConversations(conversations) {
  return (Array.isArray(conversations) ? conversations : []).filter((row) =>
    (row.messages || []).some((msg) => msg?.role === 'user' && String(msg.text || '').trim()),
  )
}

function shouldAutoOfferImport(userId, conversations) {
  const eligible = eligibleGuestConversations(conversations)
  if (!eligible.length) return false
  const record = promptRecord(userId)
  if (record?.status === 'declined') return false
  const imported = new Set(record?.importedGuestIds || [])
  return eligible.some((row) => !imported.has(row.id))
}

function buildImportPayload({ conversations, moments, consent }) {
  return {
    consent: consent === true,
    conversations: eligibleGuestConversations(conversations).map((row) => ({
      guestId: row.id,
      title: row.title || '',
      modeId: row.modeId || row.pendingModeId || 'cross',
      createdAt: row.createdAt,
      updatedAt: row.updatedAt,
      messages: (row.messages || []).map((msg) => ({
        role: msg.role,
        text: msg.text,
        at: msg.at,
        modeId: msg.modeId || null,
        origin: msg.origin || null,
      })),
    })),
    moments: (Array.isArray(moments) ? moments : [])
      .filter((row) => String(row?.text || '').trim())
      .map((row) => ({
        guestId: row.id,
        text: row.text,
        source: row.source,
        guestConversationId: row.conversationId || null,
        createdAt: row.createdAt,
      })),
  }
}

module.exports = {
  PROMPT_KEY,
  promptRecord,
  markPrompt,
  eligibleGuestConversations,
  shouldAutoOfferImport,
  buildImportPayload,
}

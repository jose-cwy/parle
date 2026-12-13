const GUEST_KEY = 'parle.moments.guest.v1'

function loadGuestMoments() {
  if (typeof window === 'undefined') return []
  try {
    const rows = JSON.parse(window.localStorage.getItem(GUEST_KEY) || '[]')
    return Array.isArray(rows) ? rows : []
  } catch {
    return []
  }
}

function saveGuestMoments(rows) {
  window.localStorage.setItem(GUEST_KEY, JSON.stringify(rows))
}

async function listMoments({ isAuthed }) {
  if (!isAuthed) return loadGuestMoments()
  const res = await fetch('/api/moments')
  if (!res.ok) return []
  const data = await res.json()
  return data.moments || []
}

function sameMoment(row, text, conversationId) {
  return row?.text === text && (row.conversationId || null) === (conversationId || null)
}

const EXCERPT_MIN_CHARS = 24
const MOMENT_PREVIEW_CHARS = 280

function resolveMomentSaveText(fullText, selection) {
  const full = String(fullText || '').replace(/\s+/g, ' ').trim()
  const sel = String(selection || '').replace(/\s+/g, ' ').trim()
  if (!full) return { text: '', source: 'response' }
  if (!sel || sel.length < EXCERPT_MIN_CHARS || sel === full) {
    return { text: full, source: 'response' }
  }
  if (!full.includes(sel)) return { text: full, source: 'response' }
  return { text: sel, source: 'excerpt' }
}

function formatMomentWhen(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  const now = new Date()
  const sameDay =
    date.getFullYear() === now.getFullYear()
    && date.getMonth() === now.getMonth()
    && date.getDate() === now.getDate()
  const time = date.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
  if (sameDay) return `Today · ${time}`
  const yesterday = new Date(now)
  yesterday.setDate(now.getDate() - 1)
  const isYesterday =
    date.getFullYear() === yesterday.getFullYear()
    && date.getMonth() === yesterday.getMonth()
    && date.getDate() === yesterday.getDate()
  if (isYesterday) return `Yesterday · ${time}`
  return date.toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' })
}

function momentDayKey(value) {
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return 'unknown'
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`
}

function momentDayLabel(value) {
  const formatted = formatMomentWhen(value)
  if (formatted.startsWith('Today')) return 'Today'
  if (formatted.startsWith('Yesterday')) return 'Yesterday'
  const date = new Date(value)
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleDateString([], { weekday: 'long', day: 'numeric', month: 'long' })
}

async function findSavedMoment({ isAuthed, text, conversationId }) {
  const body = String(text || '').trim()
  if (!body) return null
  const rows = await listMoments({ isAuthed })
  return rows.find((row) => sameMoment(row, body, conversationId)) || null
}

async function saveMoment({ isAuthed, text, conversationId, source }) {
  const body = String(text || '').trim()
  if (!body) {
    throw new Error('Nothing to save.')
  }
  if (!isAuthed) {
    try {
      const existing = loadGuestMoments().find((row) => sameMoment(row, body, conversationId))
      if (existing) return existing
      const next = {
        id: `guest-${Date.now()}`,
        text: body,
        source: source === 'excerpt' ? 'excerpt' : 'response',
        conversationId: conversationId || null,
        createdAt: new Date().toISOString(),
        conversationAvailable: Boolean(conversationId),
        guest: true,
      }
      saveGuestMoments([next, ...loadGuestMoments()])
      return next
    } catch {
      throw new Error('Could not save this Moment on this device.')
    }
  }
  const res = await fetch('/api/moments', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ text: body, conversationId, source }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || !data.moment) {
    throw new Error('Could not save this Moment. Try again.')
  }
  return data.moment
}

async function removeMoment({ isAuthed, id }) {
  if (!isAuthed) {
    saveGuestMoments(loadGuestMoments().filter((row) => row.id !== id))
    return true
  }
  const res = await fetch(`/api/moments/${id}`, { method: 'DELETE' })
  return res.ok
}

function countGuestMomentsForConversation(conversationId) {
  if (!conversationId) return 0
  return loadGuestMoments().filter((row) => row.conversationId === conversationId).length
}

function momentHasLiveConversation(moment, existingIds) {
  if (!moment?.conversationAvailable || !moment?.conversationId) return false
  if (existingIds instanceof Set) return existingIds.has(moment.conversationId)
  return true
}

function remapGuestMomentConversationIds(fromId, toId) {
  if (!fromId || !toId || fromId === toId) return 0
  const rows = loadGuestMoments()
  let changed = 0
  const next = rows.map((row) => {
    if (row.conversationId !== fromId) return row
    changed += 1
    return { ...row, conversationId: toId, conversationAvailable: true }
  })
  if (changed) saveGuestMoments(next)
  return changed
}

function applyGuestConversationDelete(conversationId, keepMoments) {
  const rows = loadGuestMoments()
  if (keepMoments) {
    saveGuestMoments(
      rows.map((row) =>
        row.conversationId === conversationId
          ? { ...row, conversationId: null, conversationAvailable: false }
          : row,
      ),
    )
    return
  }
  saveGuestMoments(rows.filter((row) => row.conversationId !== conversationId))
}

export {
  GUEST_KEY,
  EXCERPT_MIN_CHARS,
  MOMENT_PREVIEW_CHARS,
  listMoments,
  findSavedMoment,
  saveMoment,
  removeMoment,
  loadGuestMoments,
  countGuestMomentsForConversation,
  applyGuestConversationDelete,
  remapGuestMomentConversationIds,
  momentHasLiveConversation,
  resolveMomentSaveText,
  formatMomentWhen,
  momentDayKey,
  momentDayLabel,
}

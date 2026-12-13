const VIEW_KEY = 'parle.canvas.view'
const THREAD_KEY = 'parle.canvas.threads.v1'
const COLLAPSE_LINES = 5
const LONG_CHARS = 520

function loadViewPreference() {
  if (typeof window === 'undefined') return 'chat'
  try {
    const value = window.localStorage.getItem(VIEW_KEY)
    return value === 'focus' ? 'focus' : 'chat'
  } catch {
    return 'chat'
  }
}

function saveViewPreference(view) {
  if (typeof window === 'undefined') return
  try {
    window.localStorage.setItem(VIEW_KEY, view === 'focus' ? 'focus' : 'chat')
  } catch {
    /* ignore */
  }
}

function pairExchanges(messages = []) {
  const list = (messages || []).filter((msg) => msg?.role === 'user' || msg?.role === 'assistant')
  const exchanges = []
  let pendingUser = null
  list.forEach((msg, index) => {
    if (msg.role === 'user') {
      if (pendingUser) {
        exchanges.push({
          user: pendingUser.msg,
          assistant: null,
          userIndex: pendingUser.index,
          assistantIndex: -1,
        })
      }
      pendingUser = { msg, index }
      return
    }
    if (pendingUser) {
      exchanges.push({
        user: pendingUser.msg,
        assistant: msg,
        userIndex: pendingUser.index,
        assistantIndex: index,
      })
      pendingUser = null
      return
    }
    exchanges.push({
      user: null,
      assistant: msg,
      userIndex: -1,
      assistantIndex: index,
    })
  })
  if (pendingUser) {
    exchanges.push({
      user: pendingUser.msg,
      assistant: null,
      userIndex: pendingUser.index,
      assistantIndex: -1,
    })
  }
  return exchanges
}

function isLongText(text) {
  return String(text || '').trim().length >= LONG_CHARS
}

function shouldUseLongFocus(exchange, streamingText = '') {
  if (!exchange) return false
  return (
    isLongText(exchange.user?.text) ||
    isLongText(exchange.assistant?.text) ||
    isLongText(streamingText)
  )
}

function chapterHeading(timestamp) {
  const date = new Date(Number(timestamp) || Date.now())
  if (Number.isNaN(date.getTime())) return 'This session'
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  const startOfThat = new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime()
  const diff = startOfToday - startOfThat
  if (diff === 0) return 'Today'
  if (diff === 86400000) return 'Yesterday'
  return date.toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' })
}

function formatChapterTime(timestamp) {
  const date = new Date(Number(timestamp) || Date.now())
  if (Number.isNaN(date.getTime())) return ''
  return date.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function buildChapters(messages = []) {
  const chapters = []
  ;(messages || []).forEach((msg, index) => {
    if (msg.role !== 'user' && msg.role !== 'assistant') return
    const heading = chapterHeading(msg.at)
    const last = chapters[chapters.length - 1]
    if (!last || last.heading !== heading) {
      chapters.push({
        heading,
        startIndex: index,
        startId: msg.id ? String(msg.id) : null,
        time: msg.at,
        timeLabel: formatChapterTime(msg.at),
        count: 1,
      })
    } else {
      last.count += 1
    }
  })
  return chapters
}

function messagePreview(text, max = 88) {
  const value = String(text || '').replace(/\s+/g, ' ').trim()
  if (!value) return 'Empty message'
  if (value.length <= max) return value
  return `${value.slice(0, max).trim()}…`
}

function selectableMessages(messages = []) {
  return (messages || []).filter(
    (msg) => (msg.role === 'user' || msg.role === 'assistant') && String(msg.text || '').trim(),
  )
}

function normalizeThread(thread, messages = []) {
  if (!thread) return null
  const name = String(thread.name || thread.label || '').trim() || 'Thread'
  if (Array.isArray(thread.messageIds)) {
    return {
      id: String(thread.id),
      name,
      messageIds: thread.messageIds.map((id) => String(id)).filter(Boolean),
    }
  }
  const index = Number(thread.messageIndex)
  const msg = Number.isInteger(index) ? messages[index] : null
  return {
    id: String(thread.id || Date.now()),
    name,
    messageIds: msg?.id ? [String(msg.id)] : [],
  }
}

function normalizeThreads(threads, messages = []) {
  return (threads || []).map((thread) => normalizeThread(thread, messages)).filter(Boolean)
}

function groupSessionsByTime(sessions = []) {
  const groups = [
    { id: 'today', label: 'Today', items: [] },
    { id: 'yesterday', label: 'Yesterday', items: [] },
    { id: 'week', label: 'This week', items: [] },
    { id: 'older', label: 'Earlier', items: [] },
  ]
  const now = new Date()
  const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime()
  sessions.forEach((session) => {
    const stamp = Number(session.updatedAt || session.lastMessageAt || session.at || Date.now())
    const start = new Date(stamp)
    const day = Number.isNaN(start.getTime())
      ? startOfToday
      : new Date(start.getFullYear(), start.getMonth(), start.getDate()).getTime()
    const diff = startOfToday - day
    if (diff <= 0) groups[0].items.push(session)
    else if (diff === 86400000) groups[1].items.push(session)
    else if (diff < 7 * 86400000) groups[2].items.push(session)
    else groups[3].items.push(session)
  })
  return groups.filter((group) => group.items.length)
}

function loadThreads(conversationKey) {
  if (typeof window === 'undefined') return []
  try {
    const all = JSON.parse(window.localStorage.getItem(THREAD_KEY) || '{}')
    return Array.isArray(all[conversationKey]) ? all[conversationKey] : []
  } catch {
    return []
  }
}

function saveThreads(conversationKey, threads) {
  if (typeof window === 'undefined') return
  try {
    const all = JSON.parse(window.localStorage.getItem(THREAD_KEY) || '{}')
    all[conversationKey] = threads
    window.localStorage.setItem(THREAD_KEY, JSON.stringify(all))
  } catch {
    /* ignore */
  }
}

function PREFERENCE_ACTIONS(modeId) {
  const id = String(modeId || 'cross')
  const common = [
    { id: 'deeper', label: 'Go deeper', prompt: 'Go a little deeper with me on what I just shared.' },
    { id: 'direct', label: 'Be more direct', prompt: 'Be more direct with me about this.' },
    { id: 'understand', label: 'Help me understand', prompt: 'Help me understand this more clearly.' },
    { id: 'listen', label: 'Just listen', prompt: 'Just listen. I do not need advice right now.' },
  ]
  if (id === 'vent') return [common[3], common[0]]
  if (id === 'emotional') return [common[3], common[0]]
  if (id === 'logical' || id === 'stop_contact') return [common[2], common[1]]
  if (id === 'talk') return [common[0], common[2]]
  return [
    { id: 'comfort', label: 'Comfort first', prompt: 'Please lead with comfort, then clarity.' },
    { id: 'clarity', label: 'Clarity first', prompt: 'Please lead with clarity, then comfort.' },
    ...common,
  ]
}

function modeInteractionActions(modeId) {
  const id = String(modeId || 'cross')
  if (id === 'cross') {
    return []
  }
  if (id === 'talk') {
    return [{ id: 'topic', label: 'Change topic', prompt: 'I would like to talk about something else.' }]
  }
  if (id === 'vent') {
    return [{ id: 'continue', label: 'Keep going', prompt: 'I am still venting. Keep listening.' }]
  }
  return []
}

export {
  VIEW_KEY,
  COLLAPSE_LINES,
  LONG_CHARS,
  loadViewPreference,
  saveViewPreference,
  pairExchanges,
  isLongText,
  shouldUseLongFocus,
  chapterHeading,
  formatChapterTime,
  buildChapters,
  messagePreview,
  selectableMessages,
  normalizeThread,
  normalizeThreads,
  groupSessionsByTime,
  loadThreads,
  saveThreads,
  PREFERENCE_ACTIONS,
  modeInteractionActions,
}

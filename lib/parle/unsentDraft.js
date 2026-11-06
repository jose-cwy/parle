const UNSENT_KEY = 'parle.chat.unsent.v1'

export function saveUnsentDraft(text) {
  if (typeof window === 'undefined') return
  const value = String(text || '')
  try {
    if (!value.trim()) {
      sessionStorage.removeItem(UNSENT_KEY)
      return
    }
    sessionStorage.setItem(UNSENT_KEY, value)
  } catch {
    /* ignore quota */
  }
}

export function loadUnsentDraft() {
  if (typeof window === 'undefined') return ''
  try {
    return String(sessionStorage.getItem(UNSENT_KEY) || '')
  } catch {
    return ''
  }
}

export function clearUnsentDraft() {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(UNSENT_KEY)
  } catch {
    /* ignore */
  }
}

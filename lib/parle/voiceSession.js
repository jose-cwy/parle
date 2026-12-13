const STATUS = {
  idle: 'idle',
  requesting: 'requesting',
  listening: 'listening',
  paused: 'paused',
  transcribing: 'transcribing',
  reviewing: 'reviewing',
  error: 'error',
}

const DEFAULT_MAX_MS = 15 * 60 * 1000
const DEFAULT_MAX_CHARS = 8000

function joinParts(left, right) {
  const a = String(left || '')
    .replace(/\s+/g, ' ')
    .trim()
  const b = String(right || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!a) return b
  if (!b) return a
  return `${a} ${b}`
}

function clipToMax(text, maxChars) {
  const value = String(text || '')
  if (value.length <= maxChars) return { text: value, clipped: false }
  return { text: value.slice(0, maxChars), clipped: true }
}

function createVoiceSession(options = {}) {
  return {
    status: STATUS.idle,
    committed: '',
    interim: '',
    snapshot: '',
    error: null,
    warning: null,
    notice: '',
    startedAt: null,
    elapsedMs: 0,
    sendConsumed: false,
    needsRestart: false,
    closing: false,
    segmentBase: '',
    engineBase: '',
    lastFinal: '',
    retryable: false,
    generation: Number.isFinite(options.generation) ? options.generation : 0,
    maxMs: Number.isFinite(options.maxMs) ? options.maxMs : DEFAULT_MAX_MS,
    maxChars: Number.isFinite(options.maxChars) ? options.maxChars : DEFAULT_MAX_CHARS,
  }
}

function nextGeneration(session) {
  return Number(session?.generation || 0) + 1
}

function capturedBeyondSnapshot(session) {
  const full = joinParts(session?.committed, session?.interim).trim()
  const snap = String(session?.snapshot || '').trim()
  if (!full) return false
  if (!snap) return true
  return full !== snap
}

function displayedTranscript(session) {
  return joinParts(session?.committed, session?.interim)
}

const BROWSER_NOTICE =
  'Microphone is on. Your browser may send audio to transcribe speech. parlé does not save recordings.'
const SERVER_NOTICE =
  'Microphone is on. parlé may send this recording to a transcription service. Recordings are not saved.'

function listeningFields(session, { snapshot = '', now = Date.now(), notice } = {}) {
  const next = createVoiceSession({ maxMs: session.maxMs, maxChars: session.maxChars })
  const snap = String(snapshot || '')
  return {
    ...next,
    committed: snap,
    snapshot: snap,
    startedAt: now,
    segmentBase: snap,
    engineBase: snap,
    lastFinal: '',
    closing: false,
    retryable: false,
    generation: nextGeneration(session),
    notice: notice || BROWSER_NOTICE,
  }
}

function startRequesting(session, options = {}) {
  return {
    ...listeningFields(session, options),
    status: STATUS.requesting,
    notice: options.notice || 'Allow the microphone, then start speaking.',
    startedAt: null,
  }
}

function confirmListening(session, { now = Date.now(), notice } = {}) {
  if (session.status !== STATUS.requesting && session.status !== STATUS.listening) return session
  return {
    ...session,
    status: STATUS.listening,
    startedAt: session.startedAt || now,
    error: null,
    notice: notice || session.notice || BROWSER_NOTICE,
  }
}

function startListening(session, options = {}) {
  return {
    ...listeningFields(session, options),
    status: STATUS.listening,
  }
}

function joinFinals(finals) {
  return (finals || []).reduce((acc, part) => joinParts(acc, part), '')
}

function readSpeechResults(results) {
  const finals = []
  const interims = []
  const list = results || []
  for (let i = 0; i < list.length; i += 1) {
    const text = String(list[i]?.[0]?.transcript || '')
    if (list[i]?.isFinal) finals.push(text)
    else interims.push(text)
  }
  return {
    finals,
    interim: interims.join(' '),
  }
}

function preferStableCommitted(previous, rebuilt) {
  const prev = String(previous || '')
    .replace(/\s+/g, ' ')
    .trim()
  const next = String(rebuilt || '')
    .replace(/\s+/g, ' ')
    .trim()
  if (!prev) return next
  if (!next) return prev
  if (next.length >= prev.length) return next
  return prev
}

function applyRecognition(session, { finals = [], interim = '', generation } = {}) {
  if (session.status !== STATUS.listening) return session
  if (generation != null && Number(generation) !== Number(session.generation)) return session
  const engineFinal = joinFinals(finals)
  const rebuilt = joinParts(session.engineBase || session.segmentBase || '', engineFinal)
  const committed = session.closing ? preferStableCommitted(session.committed, rebuilt) : rebuilt
  const combined = clipToMax(joinParts(committed, session.closing ? '' : interim), session.maxChars)
  const interimText = session.closing || combined.clipped
    ? ''
    : String(interim || '').replace(/\s+/g, ' ').trim()
  const committedText = combined.clipped
    ? combined.text
    : clipToMax(committed, session.maxChars).text
  return {
    ...session,
    committed: committedText,
    lastFinal: engineFinal,
    interim: interimText,
    warning: combined.clipped ? 'Character limit reached. Pause and edit before sending.' : session.warning,
    needsRestart: false,
  }
}

function recognitionEnded(session, { generation } = {}) {
  if (session.status !== STATUS.listening) return session
  if (generation != null && Number(generation) !== Number(session.generation)) return session
  const committed = joinParts(session.committed, session.interim)
  if (session.closing) {
    return {
      ...session,
      committed,
      interim: '',
      needsRestart: false,
    }
  }
  return {
    ...session,
    committed,
    interim: '',
    engineBase: committed,
    needsRestart: true,
  }
}

function beginClose(session) {
  if (session.status !== STATUS.listening && session.status !== STATUS.paused) return session
  return {
    ...session,
    closing: true,
    needsRestart: false,
    committed: joinParts(session.committed, session.interim),
    interim: '',
  }
}

function consumeRestart(session) {
  if (!session.needsRestart) return session
  return { ...session, needsRestart: false }
}

function pauseListening(session) {
  if (session.status !== STATUS.listening) return session
  return {
    ...session,
    status: STATUS.paused,
    committed: joinParts(session.committed, session.interim),
    interim: '',
    needsRestart: false,
    closing: false,
    engineBase: joinParts(session.committed, session.interim),
    notice: 'Paused. Nothing was sent.',
    warning: session.warning,
  }
}

function resumeListening(session, { now = Date.now(), notice } = {}) {
  if (session.status !== STATUS.paused && session.status !== STATUS.reviewing) return session
  const committed = joinParts(session.committed, session.interim)
  return {
    ...session,
    status: STATUS.listening,
    committed,
    interim: '',
    startedAt: now,
    needsRestart: false,
    error: null,
    retryable: false,
    lastFinal: '',
    closing: false,
    segmentBase: committed,
    engineBase: committed,
    notice: notice || session.notice || BROWSER_NOTICE,
  }
}

function startTranscribing(session) {
  if (
    session.status !== STATUS.listening &&
    session.status !== STATUS.paused &&
    session.status !== STATUS.reviewing &&
    session.status !== STATUS.transcribing
  ) {
    return session
  }
  return {
    ...session,
    status: STATUS.transcribing,
    committed: joinParts(session.committed, session.interim),
    interim: '',
    needsRestart: false,
    retryable: false,
    error: null,
    notice: 'Transcribing your message…',
  }
}

function applyServerSegment(session, text) {
  const server = String(text || '')
    .replace(/\s+/g, ' ')
    .trim()
  const fallback = joinParts(session.committed, session.interim)
  const next = server ? joinParts(session.segmentBase || '', server) : fallback
  const clipped = clipToMax(next, session.maxChars)
  return {
    ...session,
    status: STATUS.reviewing,
    committed: clipped.text,
    interim: '',
    needsRestart: false,
    retryable: false,
    error: null,
    warning: clipped.clipped ? 'Character limit reached.' : session.warning,
    notice: 'Edit if you want, then send when you are ready.',
  }
}

function finishListening(session, { warning } = {}) {
  if (
    session.status !== STATUS.listening &&
    session.status !== STATUS.paused &&
    !(session.status === STATUS.reviewing && session.closing)
  ) {
    if (session.status === STATUS.reviewing) return { ...session, closing: false }
    return session
  }
  const committed = joinParts(session.committed, session.interim)
  const empty = !String(committed || '').trim()
  return {
    ...session,
    status: STATUS.reviewing,
    committed,
    interim: '',
    closing: false,
    needsRestart: false,
    error: empty
      ? 'Nothing was captured. Continue talking, or cancel.'
      : session.error,
    warning: warning || session.warning,
    notice: empty
      ? 'Nothing was captured. Continue talking, or cancel.'
      : 'Edit if you want, then send when you are ready.',
  }
}

function tickElapsed(session, { deltaMs = 0 } = {}) {
  if (session.status !== STATUS.listening) return session
  const elapsedMs = Math.min(session.maxMs, session.elapsedMs + Math.max(0, deltaMs))
  if (elapsedMs >= session.maxMs) {
    return finishListening(
      { ...session, elapsedMs: session.maxMs },
      { warning: 'Recording limit reached. Review and send when ready.' },
    )
  }
  return { ...session, elapsedMs }
}

function noteNoSpeech(session) {
  if (session.status !== STATUS.listening) return session
  return {
    ...session,
    notice: 'Still listening. Pause is fine — speak when you are ready.',
  }
}

function failListening(session, { message, keepDraft = true, retryable = false, generation } = {}) {
  if (generation != null && Number(generation) !== Number(session.generation)) return session
  if (session.status === STATUS.requesting || (!session.closing && !capturedBeyondSnapshot(session))) {
    return {
      ...createVoiceSession({ maxMs: session.maxMs, maxChars: session.maxChars }),
      status: STATUS.error,
      snapshot: session.snapshot,
      generation: session.generation,
      error: message || 'Could not use the microphone.',
      notice: message || 'Could not use the microphone. You can type instead.',
      retryable: false,
    }
  }
  if (session.closing || session.status === STATUS.reviewing) {
    const committed = joinParts(session.committed, session.interim)
    const empty = !String(committed || '').trim()
    return {
      ...session,
      status: STATUS.reviewing,
      committed,
      interim: '',
      closing: false,
      needsRestart: false,
      retryable: Boolean(retryable && !empty),
      error: empty
        ? 'Nothing was captured. Continue talking, or cancel.'
        : message || 'Could not transcribe just then.',
      notice: empty
        ? 'Nothing was captured. Continue talking, or cancel.'
        : 'Transcription had a problem. Your words so far are still here.',
    }
  }
  const committed = keepDraft ? joinParts(session.committed, session.interim) : ''
  const hasDraft = Boolean(String(committed || '').trim())
  return {
    ...session,
    status: hasDraft ? STATUS.reviewing : STATUS.error,
    committed: keepDraft ? committed : '',
    interim: '',
    needsRestart: false,
    closing: false,
    retryable: Boolean(retryable && hasDraft),
    error: message || 'Could not transcribe just then.',
    notice: hasDraft
      ? 'Transcription had a problem. Your words so far are still here.'
      : message || 'Could not use the microphone.',
  }
}

function editTranscript(session, text) {
  const clipped = clipToMax(text, session.maxChars)
  return {
    ...session,
    committed: clipped.text,
    interim: '',
    warning: clipped.clipped ? 'Character limit reached.' : null,
  }
}

function cancelListening(session) {
  return createVoiceSession({ maxMs: session.maxMs, maxChars: session.maxChars })
}

function takeSend(session) {
  if (
    session.sendConsumed
    || session.closing
    || session.status === STATUS.transcribing
    || session.status === STATUS.listening
    || session.status === STATUS.requesting
    || session.status === STATUS.paused
  ) {
    return { session, accepted: false, text: '' }
  }
  const text = displayedTranscript(session).trim()
  if (!text) {
    return { session, accepted: false, text: '' }
  }
  return {
    session: {
      ...cancelListening(session),
      sendConsumed: true,
    },
    accepted: true,
    text,
  }
}

function formatElapsed(ms) {
  const total = Math.max(0, Math.floor(Number(ms || 0) / 1000))
  const minutes = Math.floor(total / 60)
  const seconds = total % 60
  return `${minutes}:${String(seconds).padStart(2, '0')}`
}

function isActiveStatus(status) {
  return (
    status === STATUS.requesting ||
    status === STATUS.listening ||
    status === STATUS.paused ||
    status === STATUS.transcribing ||
    status === STATUS.reviewing
  )
}

function getSpeechRecognitionCtor(win = globalThis) {
  if (!win) return null
  return win.SpeechRecognition || win.webkitSpeechRecognition || null
}

function recognitionLang(win = globalThis) {
  const lang = String(win?.navigator?.language || '')
  if (/^en-(US|GB|AU|IN)$/i.test(lang)) return lang
  return 'en-US'
}

function voiceConversationKey(activeSessionId) {
  const id = String(activeSessionId || '')
  if (id && id !== 'current-live') return id
  return 'live'
}

export {
  STATUS,
  DEFAULT_MAX_MS,
  DEFAULT_MAX_CHARS,
  joinParts,
  clipToMax,
  createVoiceSession,
  displayedTranscript,
  startListening,
  startRequesting,
  confirmListening,
  capturedBeyondSnapshot,
  noteNoSpeech,
  applyRecognition,
  readSpeechResults,
  recognitionEnded,
  beginClose,
  consumeRestart,
  pauseListening,
  resumeListening,
  startTranscribing,
  applyServerSegment,
  finishListening,
  tickElapsed,
  failListening,
  editTranscript,
  cancelListening,
  takeSend,
  formatElapsed,
  isActiveStatus,
  getSpeechRecognitionCtor,
  recognitionLang,
  voiceConversationKey,
  BROWSER_NOTICE,
  SERVER_NOTICE,
}

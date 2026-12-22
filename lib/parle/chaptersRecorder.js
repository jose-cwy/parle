export const CHAPTERS_MAX_SECONDS = 5 * 60

export const CHAPTERS_VIDEO_CONSTRAINTS = {
  audio: true,
  video: {
    facingMode: 'user',
    width: { ideal: 720 },
    height: { ideal: 720 },
    frameRate: { ideal: 24, max: 30 },
  },
}

export const CHAPTERS_AUDIO_CONSTRAINTS = {
  audio: true,
  video: false,
}

const VIDEO_MIME = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
]

const AUDIO_MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']

export function chaptersMediaSupported(globals = globalThis) {
  const nav = globals.navigator
  return Boolean(
    nav
      && nav.mediaDevices
      && typeof nav.mediaDevices.getUserMedia === 'function'
      && typeof globals.MediaRecorder === 'function',
  )
}

export function pickChaptersMime(mode, recorder = globalThis.MediaRecorder) {
  if (!recorder || typeof recorder.isTypeSupported !== 'function') return ''
  const list = mode === 'audio' ? AUDIO_MIME : VIDEO_MIME
  return list.find((type) => recorder.isTypeSupported(type)) || ''
}

export function chaptersPauseSupported(recorder) {
  return Boolean(
    recorder
      && typeof recorder.pause === 'function'
      && typeof recorder.resume === 'function',
  )
}

export function mapChaptersMediaError(error) {
  const name = error?.name || ''
  if (name === 'NotAllowedError' || name === 'PermissionDeniedError') {
    return {
      kind: 'permission',
      message: 'Camera or microphone access was not granted. You can still use the rest of Parlé, and try Chapters again from your browser settings.',
    }
  }
  if (name === 'NotFoundError' || name === 'DevicesNotFoundError' || name === 'OverconstrainedError') {
    return {
      kind: 'unavailable',
      message: 'No camera or microphone was available on this device.',
    }
  }
  if (name === 'NotReadableError' || name === 'AbortError' || name === 'TrackStartError') {
    return {
      kind: 'unavailable',
      message: 'The camera or microphone could not be started. Another app may be using it.',
    }
  }
  if (name === 'SecurityError' || name === 'TypeError') {
    return {
      kind: 'unsupported',
      message: 'This browser cannot start a private recording here.',
    }
  }
  return {
    kind: 'unavailable',
    message: 'Recording could not start just then. Nothing was saved.',
  }
}

export function resolveChaptersMaxSeconds(query, env = process.env.NODE_ENV) {
  if (env === 'production') return CHAPTERS_MAX_SECONDS
  const raw = Array.isArray(query?.maxSeconds) ? query.maxSeconds[0] : query?.maxSeconds
  const value = Number(raw)
  if (Number.isFinite(value) && value >= 1 && value <= CHAPTERS_MAX_SECONDS) {
    return Math.floor(value)
  }
  return CHAPTERS_MAX_SECONDS
}

export function mediaConstraintsForMode(mode) {
  return mode === 'audio' ? CHAPTERS_AUDIO_CONSTRAINTS : CHAPTERS_VIDEO_CONSTRAINTS
}

export function stopMediaStream(stream) {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      /* ignore */
    }
  }
}

export function chaptersSessionIsHeld(phase) {
  return phase === 'preview'
    || phase === 'recording'
    || phase === 'paused'
    || phase === 'review'
    || phase === 'requesting'
}

export function chaptersHideAction(phase) {
  if (phase === 'recording' || phase === 'paused') return 'finish'
  if (phase === 'preview' || phase === 'requesting') return 'release'
  return 'none'
}

export function chaptersHasUnsavedCapture(phase, saveState) {
  if (saveState === 'saving') return true
  return phase === 'recording' || phase === 'paused' || phase === 'review'
}

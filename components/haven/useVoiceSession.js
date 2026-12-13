import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import { LIMITS } from '../../lib/security/sanitize'
import {
  applyRecognition,
  applyServerSegment,
  BROWSER_NOTICE,
  cancelListening,
  beginClose,
  consumeRestart,
  createVoiceSession,
  displayedTranscript,
  failListening,
  finishListening,
  getSpeechRecognitionCtor,
  readSpeechResults,
  recognitionLang,
  isActiveStatus,
  pauseListening,
  recognitionEnded,
  resumeListening,
  SERVER_NOTICE,
  startRequesting,
  confirmListening,
  startTranscribing,
  takeSend,
  tickElapsed,
  editTranscript,
  noteNoSpeech,
} from '../../lib/parle/voiceSession'

function mapSpeechError(code) {
  if (code === 'not-allowed' || code === 'service-not-allowed') {
    return {
      message: 'Microphone access needed. Check your browser settings.',
      keepDraft: true,
      fatalPermission: true,
    }
  }
  if (code === 'audio-capture') {
    return { message: 'No microphone was found.', keepDraft: true }
  }
  if (code === 'network') {
    return {
      message: 'Transcription lost the connection. Your words so far are still here.',
      keepDraft: true,
      retryable: true,
    }
  }
  if (code === 'no-speech') {
    return { noSpeech: true }
  }
  if (code === 'aborted') {
    return null
  }
  return {
    message: 'Could not transcribe just then. Your words so far are still here.',
    keepDraft: true,
    retryable: true,
  }
}

function stopTracks(stream) {
  if (!stream) return
  for (const track of stream.getTracks()) {
    try {
      track.stop()
    } catch {
      /* ignore */
    }
  }
}

function pickRecorderMime() {
  if (typeof MediaRecorder === 'undefined') return ''
  const candidates = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4']
  return candidates.find((type) => MediaRecorder.isTypeSupported(type)) || ''
}

function concatBlobs(existing, next) {
  if (!existing) return next || null
  if (!next) return existing
  return new Blob([existing, next], { type: next.type || existing.type || 'audio/webm' })
}

function blobToDataUrl(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result || ''))
    reader.onerror = () => reject(new Error('read_failed'))
    reader.readAsDataURL(blob)
  })
}

export default function useVoiceSession({ setDraft, draft, disabled, conversationKey } = {}) {
  const [session, setSession] = useState(() =>
    createVoiceSession({ maxChars: LIMITS.chatMessage }),
  )
  const [levels, setLevels] = useState(() => Array(12).fill(0.12))
  const [amplitude, setAmplitude] = useState(0.36)
  const [unavailableReason, setUnavailableReason] = useState('')
  const [serverVoice, setServerVoice] = useState({ enabled: false, disclosure: BROWSER_NOTICE })
  const sessionRef = useRef(session)
  const recognitionRef = useRef(null)
  const streamRef = useRef(null)
  const audioRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const heldBlobRef = useRef(null)
  const heldDurationRef = useRef(0)
  const rafRef = useRef(0)
  const tickRef = useRef(0)
  const conversationRef = useRef(conversationKey)
  const finishingRef = useRef(false)
  const closeTimerRef = useRef(0)

  useEffect(() => {
    sessionRef.current = session
  }, [session])

  const [available, setAvailable] = useState(false)

  useEffect(() => {
    let cancelled = false
    const browser = Boolean(getSpeechRecognitionCtor(window))
    const recorder = typeof MediaRecorder !== 'undefined'
    setAvailable(browser)
    if (!browser) setUnavailableReason('Voice needs Chrome, Edge, or Safari on this device.')
    fetch('/api/voice/status')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (cancelled) return
        if (data) {
          setServerVoice({
            enabled: Boolean(data.enabled),
            disclosure: data.disclosure || BROWSER_NOTICE,
            maxBytes: data.maxBytes,
          })
        }
        const ok = browser || (Boolean(data?.enabled) && recorder && Boolean(navigator.mediaDevices?.getUserMedia))
        setAvailable(ok)
        if (!ok) setUnavailableReason('Voice needs Chrome, Edge, or Safari on this device.')
      })
      .catch(() => {
        if (cancelled) return
        setAvailable(browser)
        if (!browser) setUnavailableReason('Voice needs Chrome, Edge, or Safari on this device.')
      })
    return () => {
      cancelled = true
    }
  }, [])

  const dropHeldAudio = useCallback(() => {
    heldBlobRef.current = null
    heldDurationRef.current = 0
    chunksRef.current = []
  }, [])

  const releaseAudio = useCallback(() => {
    if (rafRef.current) {
      cancelAnimationFrame(rafRef.current)
      rafRef.current = 0
    }
    const recorder = recorderRef.current
    recorderRef.current = null
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        /* ignore */
      }
    }
    const audio = audioRef.current
    audioRef.current = null
    if (audio?.context) {
      audio.context.close().catch(() => {})
    }
    stopTracks(streamRef.current)
    streamRef.current = null
    setLevels(Array(12).fill(0.12))
    setAmplitude(0.36)
  }, [])

  const stopRecognition = useCallback((opts = {}) => {
    const recognition = recognitionRef.current
    if (!recognition) return
    if (opts.keepInstance) {
      try {
        recognition.stop()
      } catch {
        /* already stopped */
      }
      return
    }
    recognitionRef.current = null
    recognition.onresult = null
    recognition.onerror = null
    recognition.onend = null
    try {
      recognition.stop()
    } catch {
      /* already stopped */
    }
  }, [])

  const pumpLevels = useCallback(() => {
    const analyser = audioRef.current?.analyser
    if (!analyser) return
    const buffer = audioRef.current.buffer
    analyser.getByteTimeDomainData(buffer)
    let sum = 0
    const next = []
    const step = Math.max(1, Math.floor(buffer.length / 12))
    for (let i = 0; i < 12; i += 1) {
      let peak = 0
      const start = i * step
      for (let j = start; j < start + step && j < buffer.length; j += 1) {
        const sample = Math.abs(buffer[j] - 128) / 128
        peak = Math.max(peak, sample)
        sum += sample * sample
      }
      next.push(Math.max(0.08, Math.min(1, peak * 2.2)))
    }
    const rms = Math.sqrt(sum / Math.max(1, buffer.length))
    const target = Math.min(1.35, 0.4 + rms * 4.32)
    setLevels(next)
    setAmplitude((prev) => prev + (target - prev) * 0.32)
    rafRef.current = requestAnimationFrame(pumpLevels)
  }, [])

  const attachAnalyser = useCallback(
    async (stream) => {
      const Ctx = window.AudioContext || window.webkitAudioContext
      if (!Ctx) return
      try {
        const context = new Ctx()
        if (context.state === 'suspended') {
          await context.resume().catch(() => {})
        }
        const source = context.createMediaStreamSource(stream)
        const analyser = context.createAnalyser()
        analyser.fftSize = 256
        analyser.smoothingTimeConstant = 0.72
        source.connect(analyser)
        audioRef.current = {
          context,
          analyser,
          buffer: new Uint8Array(analyser.fftSize),
        }
        pumpLevels()
      } catch {
        /* waveform is optional; SpeechRecognition uses its own capture */
      }
    },
    [pumpLevels],
  )

  const startRecorder = useCallback((stream) => {
    if (!serverVoice.enabled || typeof MediaRecorder === 'undefined') return
    const mime = pickRecorderMime()
    let recorder
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    } catch {
      return
    }
    chunksRef.current = []
    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size) chunksRef.current.push(event.data)
    }
    recorderRef.current = recorder
    try {
      recorder.start(1000)
    } catch {
      recorderRef.current = null
    }
  }, [serverVoice.enabled])

  const collectRecording = useCallback(() => {
    const recorder = recorderRef.current
    const chunks = chunksRef.current
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.requestData?.()
        recorder.stop()
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null
    if (!chunks.length) return null
    const type = chunks[0]?.type || 'audio/webm'
    const blob = new Blob(chunks, { type })
    chunksRef.current = []
    return blob
  }, [])

  const listeningNotice = serverVoice.enabled ? SERVER_NOTICE : serverVoice.disclosure || BROWSER_NOTICE

  const finalizeClose = useCallback(() => {
    if (!finishingRef.current && sessionRef.current.status !== 'listening' && !sessionRef.current.closing) {
      return
    }
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = 0
    }
    finishingRef.current = false
    stopRecognition()
    releaseAudio()
    dropHeldAudio()
    setSession((prev) => finishListening(prev))
  }, [dropHeldAudio, releaseAudio, stopRecognition])

  const bindRecognition = useCallback(
    (recognition) => {
      recognition.lang = recognitionLang(window)
      recognition.interimResults = true
      recognition.continuous = true
      recognition.maxAlternatives = 1
      const boundGeneration = sessionRef.current.generation
      const boundConversation = conversationRef.current

      recognition.onstart = () => {
        if (conversationRef.current !== boundConversation) return
        setSession((prev) => confirmListening(prev, { notice: listeningNotice }))
      }

      recognition.onresult = (event) => {
        if (conversationRef.current !== boundConversation) return
        if (sessionRef.current.generation !== boundGeneration) return
        const { finals, interim } = readSpeechResults(event.results)
        setAmplitude((prev) => Math.max(prev, 1.08))
        setSession((prev) => applyRecognition(prev, { finals, interim, generation: boundGeneration }))
      }

      recognition.onerror = (event) => {
        if (conversationRef.current !== boundConversation) return
        if (sessionRef.current.generation !== boundGeneration) return
        const mappedEarly = mapSpeechError(event.error)
        if (mappedEarly?.noSpeech) {
          setSession((prev) => noteNoSpeech(prev))
          return
        }
        if (sessionRef.current.closing || finishingRef.current) {
          if (event.error === 'not-allowed' || event.error === 'service-not-allowed') {
            if (closeTimerRef.current) {
              window.clearTimeout(closeTimerRef.current)
              closeTimerRef.current = 0
            }
            finishingRef.current = false
            stopRecognition()
            releaseAudio()
            dropHeldAudio()
            setSession((prev) => failListening(prev, mapSpeechError(event.error) || {
              message: 'Microphone access needed. Check your browser settings.',
              keepDraft: true,
            }))
          }
          return
        }
        const mapped = mapSpeechError(event.error)
        if (!mapped || mapped.noSpeech) return
        if (mapped.fatalPermission) {
          stopRecognition()
          releaseAudio()
          dropHeldAudio()
          setSession((prev) => failListening(prev, mapped))
          return
        }
        setSession((prev) => failListening(prev, mapped))
      }

      recognition.onend = () => {
        if (conversationRef.current !== boundConversation) return
        if (sessionRef.current.generation !== boundGeneration) return
        if (sessionRef.current.closing || finishingRef.current) {
          setSession((prev) => recognitionEnded(prev, { generation: boundGeneration }))
          return
        }
        setSession((prev) => {
          if (prev.status !== 'listening' || prev.closing) return prev
          return recognitionEnded(prev, { generation: boundGeneration })
        })
      }
    },
    [dropHeldAudio, finalizeClose, listeningNotice, releaseAudio, stopRecognition],
  )

  const openMic = useCallback(async () => {
    const SpeechRecognitionCtor = getSpeechRecognitionCtor(window)
    const canRecord = serverVoice.enabled && typeof MediaRecorder !== 'undefined'
    if (!SpeechRecognitionCtor && !canRecord) {
      setUnavailableReason('Voice needs Chrome, Edge, or Safari on this device.')
      return false
    }
    try {
      if (SpeechRecognitionCtor) {
        const recognition = new SpeechRecognitionCtor()
        bindRecognition(recognition)
        recognitionRef.current = recognition
        recognition.start()
        window.setTimeout(() => {
          setSession((prev) => (prev.status === 'requesting' ? confirmListening(prev, { notice: listeningNotice }) : prev))
        }, 450)
      }
      if (canRecord) {
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            audio: {
              echoCancellation: false,
              noiseSuppression: false,
              autoGainControl: false,
            },
          })
          streamRef.current = stream
          await attachAnalyser(stream)
          startRecorder(stream)
        } catch {
          /* MediaRecorder path needs the stream; browser STT uses its own capture */
        }
      }
      return true
    } catch {
      releaseAudio()
      setSession((prev) =>
        failListening(prev, {
          message: 'Microphone access needed. Check your browser settings.',
          keepDraft: true,
        }),
      )
      return false
    }
  }, [attachAnalyser, bindRecognition, listeningNotice, releaseAudio, serverVoice.enabled, startRecorder])

  const start = useCallback(async () => {
    if (disabled || finishingRef.current) return
    dropHeldAudio()
    setSession((prev) => {
      const next = startRequesting(prev, { snapshot: draft || '', notice: listeningNotice })
      sessionRef.current = next
      return next
    })
    const opened = await openMic()
    if (!opened) {
      setSession((prev) =>
        failListening(prev, {
          message: 'Microphone access needed. Check your browser settings.',
          keepDraft: true,
        }),
      )
    }
  }, [disabled, draft, dropHeldAudio, listeningNotice, openMic])

  const pause = useCallback(() => {
    const blob = collectRecording()
    if (blob) heldBlobRef.current = concatBlobs(heldBlobRef.current, blob)
    heldDurationRef.current = sessionRef.current.elapsedMs
    stopRecognition()
    releaseAudio()
    setSession((prev) => pauseListening(prev))
  }, [collectRecording, releaseAudio, stopRecognition])

  const resume = useCallback(async () => {
    if (disabled || finishingRef.current) return
    if (sessionRef.current.status === 'reviewing') dropHeldAudio()
    setSession((prev) => {
      const next = resumeListening(prev, { notice: listeningNotice })
      sessionRef.current = next
      return next
    })
    const opened = await openMic()
    if (!opened) {
      setSession((prev) =>
        failListening(prev, {
          message: 'Microphone access needed. Check your browser settings.',
          keepDraft: true,
        }),
      )
    }
  }, [disabled, dropHeldAudio, listeningNotice, openMic])

  const requestServerTranscript = useCallback(
    async (blob, durationMs) => {
      const audio = await blobToDataUrl(blob)
      const res = await fetch('/api/voice/transcribe', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          audio,
          mimeType: blob.type || 'audio/webm',
          durationMs,
        }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        const err = new Error(payload.message || 'Could not transcribe just then.')
        err.retryable = res.status >= 500 || res.status === 429
        throw err
      }
      return String(payload.text || '')
    },
    [],
  )

  const finish = useCallback(async () => {
    if (finishingRef.current || sessionRef.current.closing) return
    const blob = concatBlobs(heldBlobRef.current, collectRecording())
    const durationMs = sessionRef.current.elapsedMs || heldDurationRef.current
    if (serverVoice.enabled && blob) {
      finishingRef.current = true
      heldBlobRef.current = blob
      heldDurationRef.current = durationMs
      stopRecognition()
      releaseAudio()
      setSession((prev) => startTranscribing(prev))
      try {
        const text = await requestServerTranscript(blob, durationMs)
        dropHeldAudio()
        setSession((prev) => applyServerSegment(prev, text))
      } catch (error) {
        setSession((prev) =>
          failListening(prev, {
            message: error?.message || 'Could not transcribe just then. Your words so far are still here.',
            keepDraft: true,
            retryable: true,
          }),
        )
      } finally {
        finishingRef.current = false
      }
      return
    }
    finishingRef.current = true
    setSession((prev) => beginClose(prev))
    if (recognitionRef.current) {
      stopRecognition({ keepInstance: true })
      closeTimerRef.current = window.setTimeout(() => {
        finalizeClose()
      }, 1200)
      return
    }
    finalizeClose()
  }, [
    collectRecording,
    dropHeldAudio,
    finalizeClose,
    releaseAudio,
    requestServerTranscript,
    serverVoice.enabled,
    stopRecognition,
  ])

  const retry = useCallback(async () => {
    const blob = heldBlobRef.current
    if (!blob || finishingRef.current) return
    finishingRef.current = true
    setSession((prev) => startTranscribing(prev))
    try {
      const text = await requestServerTranscript(blob, heldDurationRef.current)
      dropHeldAudio()
      setSession((prev) => applyServerSegment(prev, text))
    } catch (error) {
      setSession((prev) =>
        failListening(prev, {
          message: error?.message || 'Still could not transcribe. You can edit and send what you have.',
          keepDraft: true,
          retryable: true,
        }),
      )
    } finally {
      finishingRef.current = false
    }
  }, [dropHeldAudio, requestServerTranscript])

  const cancel = useCallback(() => {
    finishingRef.current = false
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current)
      closeTimerRef.current = 0
    }
    collectRecording()
    dropHeldAudio()
    stopRecognition()
    releaseAudio()
    setSession((prev) => {
      const restored = prev.snapshot || ''
      setDraft?.(restored)
      return cancelListening(prev)
    })
  }, [collectRecording, dropHeldAudio, releaseAudio, setDraft, stopRecognition])

  const keepDraftAndClose = useCallback(() => {
    collectRecording()
    dropHeldAudio()
    stopRecognition()
    releaseAudio()
    setSession((prev) => {
      setDraft?.(displayedTranscript(prev))
      return cancelListening(prev)
    })
  }, [collectRecording, dropHeldAudio, releaseAudio, setDraft, stopRecognition])

  const edit = useCallback((text) => {
    setSession((prev) => editTranscript(prev, text))
  }, [])

  const send = useCallback(() => {
    let payload = ''
    setSession((prev) => {
      const { session: next, accepted, text } = takeSend(prev)
      if (accepted) payload = text
      return next
    })
    if (payload) dropHeldAudio()
    return payload
  }, [dropHeldAudio])

  useEffect(() => {
    if (conversationRef.current === conversationKey) return
    conversationRef.current = conversationKey
    if (isActiveStatus(sessionRef.current.status)) cancel()
  }, [cancel, conversationKey])

  useEffect(() => {
    if (session.status !== 'listening' || audioRef.current) return undefined
    let frame = 0
    const decay = () => {
      setAmplitude((prev) => prev + (0.42 - prev) * 0.08)
      frame = requestAnimationFrame(decay)
    }
    frame = requestAnimationFrame(decay)
    return () => cancelAnimationFrame(frame)
  }, [session.status])

  useEffect(() => {
    const onHidden = () => {
      if (document.visibilityState === 'hidden' && sessionRef.current.status === 'listening') pause()
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onHidden)
    }
  }, [pause])

  useEffect(() => {
    const vv = window.visualViewport
    if (!vv) return undefined
    const sync = () => {
      const inset = Math.max(0, window.innerHeight - vv.height - vv.offsetTop)
      document.documentElement.style.setProperty('--parle-vv-bottom', `${inset}px`)
    }
    sync()
    vv.addEventListener('resize', sync)
    vv.addEventListener('scroll', sync)
    return () => {
      vv.removeEventListener('resize', sync)
      vv.removeEventListener('scroll', sync)
    }
  }, [])

  useEffect(() => {
    if (session.status !== 'listening' || !session.needsRestart || session.closing) return undefined
    const recognition = recognitionRef.current
    if (!recognition) return undefined
    try {
      recognition.start()
      setSession((prev) => consumeRestart(prev))
    } catch {
      /* engine will retry on the next end */
    }
    return undefined
  }, [session.needsRestart, session.status])

  useEffect(() => {
    if (session.status !== 'listening') {
      if (tickRef.current) {
        window.clearInterval(tickRef.current)
        tickRef.current = 0
      }
      return undefined
    }
    tickRef.current = window.setInterval(() => {
      setSession((prev) => {
        const next = tickElapsed(prev, { deltaMs: 250 })
        if (next.status !== 'listening' || next.closing) {
          if (next.closing) return next
          stopRecognition()
          releaseAudio()
        }
        return next
      })
    }, 250)
    return () => {
      window.clearInterval(tickRef.current)
      tickRef.current = 0
    }
  }, [releaseAudio, session.status, stopRecognition])

  useEffect(() => {
    return () => {
      stopRecognition()
      releaseAudio()
      dropHeldAudio()
    }
  }, [dropHeldAudio, releaseAudio, stopRecognition])

  return {
    session,
    levels,
    amplitude,
    available,
    unavailableReason,
    serverEnabled: serverVoice.enabled,
    disclosure: serverVoice.disclosure,
    active: isActiveStatus(session.status),
    transcript: displayedTranscript(session),
    start,
    pause,
    resume,
    finish,
    retry,
    cancel,
    keepDraftAndClose,
    edit,
    send,
  }
}

const VoiceSessionContext = createContext(null)

export function VoiceSessionProvider({ children, setDraft, draft, disabled, conversationKey }) {
  const value = useVoiceSession({ setDraft, draft, disabled, conversationKey })
  return <VoiceSessionContext.Provider value={value}>{children}</VoiceSessionContext.Provider>
}

export function useSharedVoiceSession() {
  const ctx = useContext(VoiceSessionContext)
  if (!ctx) {
    throw new Error('useSharedVoiceSession requires VoiceSessionProvider')
  }
  return ctx
}

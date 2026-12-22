import { useCallback, useEffect, useRef, useState } from 'react'
import {
  chaptersHasUnsavedCapture,
  chaptersHideAction,
  chaptersMediaSupported,
  chaptersPauseSupported,
  mapChaptersMediaError,
  mediaConstraintsForMode,
  pickChaptersMime,
  stopMediaStream,
} from './chaptersRecorder'

function revokeUrl(url) {
  if (!url) return
  try {
    URL.revokeObjectURL(url)
  } catch {
    /* ignore */
  }
}

export default function useChaptersRecorder({ mode, maxSeconds, liveVideoRef }) {
  const [phase, setPhase] = useState('idle')
  const [error, setError] = useState(null)
  const [elapsedMs, setElapsedMs] = useState(0)
  const [objectUrl, setObjectUrl] = useState('')
  const [mimeType, setMimeType] = useState('')
  const [byteSize, setByteSize] = useState(0)
  const [pauseAvailable, setPauseAvailable] = useState(false)
  const [supported, setSupported] = useState(false)

  const streamRef = useRef(null)
  const recorderRef = useRef(null)
  const chunksRef = useRef([])
  const objectUrlRef = useRef('')
  const blobRef = useRef(null)
  const startedAtRef = useRef(0)
  const elapsedRef = useRef(0)
  const tickRef = useRef(0)
  const phaseRef = useRef('idle')
  const modeRef = useRef(mode)
  const maxRef = useRef(maxSeconds)
  const finishingRef = useRef(false)
  const recordedAtRef = useRef('')

  useEffect(() => {
    setSupported(chaptersMediaSupported())
  }, [])

  useEffect(() => {
    phaseRef.current = phase
  }, [phase])

  useEffect(() => {
    modeRef.current = mode
  }, [mode])

  useEffect(() => {
    maxRef.current = maxSeconds
  }, [maxSeconds])

  const attachLiveVideo = useCallback((stream) => {
    const node = liveVideoRef?.current
    if (!node) return
    node.srcObject = stream
    const play = node.play()
    if (play && typeof play.catch === 'function') play.catch(() => {})
  }, [liveVideoRef])

  const clearLiveVideo = useCallback(() => {
    const node = liveVideoRef?.current
    if (!node) return
    node.srcObject = null
  }, [liveVideoRef])

  const stopTicker = useCallback(() => {
    if (tickRef.current) {
      window.clearInterval(tickRef.current)
      tickRef.current = 0
    }
  }, [])

  const startTicker = useCallback(() => {
    stopTicker()
    tickRef.current = window.setInterval(() => {
      if (phaseRef.current !== 'recording') return
      const next = Date.now() - startedAtRef.current + elapsedRef.current
      const cap = maxRef.current * 1000
      setElapsedMs(Math.min(next, cap))
      if (next >= cap) {
        finishingRef.current = true
        const recorder = recorderRef.current
        if (recorder && recorder.state === 'recording') {
          try {
            recorder.stop()
          } catch {
            /* ignore */
          }
        }
      }
    }, 200)
  }, [stopTicker])

  const releaseStream = useCallback(() => {
    clearLiveVideo()
    stopMediaStream(streamRef.current)
    streamRef.current = null
  }, [clearLiveVideo])

  const releaseCapture = useCallback(() => {
    stopTicker()
    const recorder = recorderRef.current
    if (recorder && recorder.state !== 'inactive') {
      try {
        recorder.stop()
      } catch {
        /* ignore */
      }
    }
    recorderRef.current = null
    chunksRef.current = []
    blobRef.current = null
    finishingRef.current = false
    elapsedRef.current = 0
    startedAtRef.current = 0
    setElapsedMs(0)
    setByteSize(0)
    setMimeType('')
    revokeUrl(objectUrlRef.current)
    objectUrlRef.current = ''
    setObjectUrl('')
    releaseStream()
  }, [releaseStream, stopTicker])

  const cleanup = useCallback(() => {
    releaseCapture()
    setError(null)
    setPhase('idle')
  }, [releaseCapture])

  useEffect(() => {
    if (modeRef.current === 'audio') return undefined
    if (phase !== 'preview' && phase !== 'recording' && phase !== 'paused') return undefined
    attachLiveVideo(streamRef.current)
    return undefined
  }, [phase, attachLiveVideo])

  const releaseCaptureRef = useRef(releaseCapture)
  releaseCaptureRef.current = releaseCapture

  useEffect(() => () => {
    releaseCaptureRef.current()
  }, [])

  const startPreview = useCallback(async (nextMode = modeRef.current) => {
    if (!chaptersMediaSupported()) {
      setError({
        kind: 'unsupported',
        message: 'This browser cannot record video or audio privately here. Try a recent Chrome, Edge, or Safari.',
      })
      setPhase('error')
      return false
    }
    setError(null)
    setPhase('requesting')
    releaseCapture()
    setPhase('requesting')
    try {
      const stream = await navigator.mediaDevices.getUserMedia(mediaConstraintsForMode(nextMode))
      streamRef.current = stream
      for (const track of stream.getTracks()) {
        track.onended = () => {
          if (phaseRef.current === 'recording' || phaseRef.current === 'paused') {
            setError({
              kind: 'interrupted',
              message: 'The camera or microphone disconnected. If anything was captured, review it before it is lost.',
            })
            const recorder = recorderRef.current
            if (recorder && recorder.state !== 'inactive') {
              try {
                recorder.stop()
              } catch {
                /* ignore */
              }
            }
          } else if (phaseRef.current === 'preview') {
            setError({
              kind: 'interrupted',
              message: 'The camera or microphone disconnected.',
            })
            setPhase('error')
            releaseStream()
          }
        }
      }
      setPhase('preview')
      setElapsedMs(0)
      return true
    } catch (err) {
      setError(mapChaptersMediaError(err))
      setPhase('error')
      releaseStream()
      return false
    }
  }, [releaseCapture, releaseStream])

  const startRecording = useCallback(() => {
    const stream = streamRef.current
    if (!stream || phaseRef.current !== 'preview') return false
    const mime = pickChaptersMime(modeRef.current)
    let recorder
    try {
      recorder = mime ? new MediaRecorder(stream, { mimeType: mime }) : new MediaRecorder(stream)
    } catch {
      setError({
        kind: 'unsupported',
        message: 'This browser could not start a recorder for this format.',
      })
      setPhase('error')
      return false
    }
    chunksRef.current = []
    blobRef.current = null
    finishingRef.current = false
    recorderRef.current = recorder
    setPauseAvailable(chaptersPauseSupported(recorder))
    setMimeType(recorder.mimeType || mime || '')

    recorder.ondataavailable = (event) => {
      if (event.data && event.data.size > 0) chunksRef.current.push(event.data)
    }
    recorder.onerror = () => {
      setError({
        kind: 'interrupted',
        message: 'Recording stopped unexpectedly. Nothing was uploaded.',
      })
    }
    recorder.onstop = () => {
      stopTicker()
      const type = recorder.mimeType || mime || (modeRef.current === 'audio' ? 'audio/webm' : 'video/webm')
      const blob = new Blob(chunksRef.current, { type })
      blobRef.current = blob
      recorderRef.current = null
      releaseStream()
      revokeUrl(objectUrlRef.current)
      if (!blob.size) {
        setError({
          kind: 'interrupted',
          message: 'Nothing was captured. You can try again.',
        })
        setPhase('error')
        return
      }
      const url = URL.createObjectURL(blob)
      objectUrlRef.current = url
      setObjectUrl(url)
      setByteSize(blob.size)
      setPhase('review')
    }

    elapsedRef.current = 0
    startedAtRef.current = Date.now()
    recordedAtRef.current = new Date().toISOString()
    setElapsedMs(0)
    try {
      recorder.start(1000)
    } catch {
      setError({
        kind: 'unsupported',
        message: 'Recording could not start in this browser.',
      })
      setPhase('error')
      return false
    }
    setPhase('recording')
    startTicker()
    return true
  }, [releaseStream, startTicker, stopTicker])

  const pause = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'recording' || !chaptersPauseSupported(recorder)) return
    try {
      recorder.pause()
    } catch {
      return
    }
    elapsedRef.current += Date.now() - startedAtRef.current
    stopTicker()
    setElapsedMs(elapsedRef.current)
    setPhase('paused')
  }, [stopTicker])

  const resume = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || recorder.state !== 'paused') return
    try {
      recorder.resume()
    } catch {
      return
    }
    startedAtRef.current = Date.now()
    setPhase('recording')
    startTicker()
  }, [startTicker])

  const finish = useCallback(() => {
    const recorder = recorderRef.current
    if (!recorder || (recorder.state !== 'recording' && recorder.state !== 'paused')) return
    finishingRef.current = true
    if (recorder.state === 'recording') {
      elapsedRef.current += Date.now() - startedAtRef.current
    }
    stopTicker()
    setElapsedMs(elapsedRef.current)
    try {
      if (typeof recorder.requestData === 'function' && recorder.state !== 'inactive') {
        recorder.requestData()
      }
      recorder.stop()
    } catch {
      setPhase('error')
    }
  }, [stopTicker])

  useEffect(() => {
    const onHidden = (event) => {
      const hidden = event?.type === 'pagehide' || document.visibilityState === 'hidden'
      if (!hidden) return
      const action = chaptersHideAction(phaseRef.current)
      if (action === 'finish') {
        finish()
        return
      }
      if (action === 'release') {
        releaseCapture()
        setError({
          kind: 'interrupted',
          message: 'The camera and microphone were released because this page was hidden. Nothing was saved. Tap to start again.',
        })
        setPhase('error')
      }
    }
    document.addEventListener('visibilitychange', onHidden)
    window.addEventListener('pagehide', onHidden)
    return () => {
      document.removeEventListener('visibilitychange', onHidden)
      window.removeEventListener('pagehide', onHidden)
    }
  }, [finish, releaseCapture])

  const discard = useCallback(() => {
    cleanup()
  }, [cleanup])

  const retake = useCallback(async () => {
    const nextMode = modeRef.current
    releaseCapture()
    return startPreview(nextMode)
  }, [releaseCapture, startPreview])

  return {
    supported,
    pauseAvailable,
    phase,
    error,
    elapsedMs,
    objectUrl,
    mimeType,
    byteSize,
    held: chaptersHasUnsavedCapture(phase),
    startPreview,
    startRecording,
    pause,
    resume,
    finish,
    discard,
    retake,
    cleanup,
    getCapture() {
      return {
        blob: blobRef.current,
        mimeType: blobRef.current?.type || mimeType,
        byteSize: blobRef.current?.size || 0,
        durationMs: elapsedRef.current || elapsedMs,
        recordedAt: recordedAtRef.current,
        mode: modeRef.current,
      }
    },
  }
}

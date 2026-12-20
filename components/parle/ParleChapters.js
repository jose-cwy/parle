import { useEffect, useMemo, useRef, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { AnimatePresence, motion } from 'framer-motion'
import ParleMark from '../brand/ParleMark'
import { journalClientHeaders } from '../../lib/journalClientDate'
import { todayKey } from '../../lib/haven/dates'
import {
  CHAPTERS_DEVELOPMENT_FIXTURES,
  CHAPTERS_FIXTURE_SOURCE,
  chaptersFixturesAllowed,
  formatChapterClock,
  formatChapterDuration,
  groupChaptersByMonth,
  isChaptersFixturePreviewQuery,
} from '../../lib/parle/chaptersFixtures'
import {
  captureStillFromBlob,
  captureStillFromVideoElement,
  uploadChapterThumb,
} from '../../lib/parle/chaptersThumb'
import {
  chaptersHasUnsavedCapture,
  chaptersSessionIsHeld,
  resolveChaptersMaxSeconds,
} from '../../lib/parle/chaptersRecorder'
import useChaptersRecorder from '../../lib/parle/useChaptersRecorder'
import { spring } from '../../lib/motion'

function pauseOtherMedia(current) {
  if (typeof document === 'undefined') return
  document.querySelectorAll('.parle-chapters audio, .parle-chapters video').forEach((node) => {
    if (node === current) return
    if (node.classList.contains('parle-chapters__live-video')) return
    node.pause()
  })
}

function Confirm({ title, body, confirmLabel, payload, onConfirm, onCancel }) {
  return (
    <div className="parle-chapters__confirm" role="dialog" aria-modal="true" aria-labelledby="chapters-confirm-title">
      <p id="chapters-confirm-title" className="parle-chapters__headline">{title}</p>
      <p className="parle-chapters__notice">{body}</p>
      <div className="parle-chapters__actions">
        <button type="button" className="parle-chapters__ghost parle-chapters__ghost--danger" data-chapters-confirm="yes" onClick={() => onConfirm(payload)}>
          {confirmLabel}
        </button>
        <button type="button" className="parle-chapters__ghost" onClick={onCancel}>
          Keep it
        </button>
      </div>
    </div>
  )
}

export default function ParleChapters() {
  const router = useRouter()
  const fixturePreview = chaptersFixturesAllowed() && isChaptersFixturePreviewQuery(router.query)
  const maxSeconds = resolveChaptersMaxSeconds(router.query)
  const liveVideoRef = useRef(null)
  const reviewVideoRef = useRef(null)
  const stageRef = useRef(null)

  const [mode, setMode] = useState('video')
  const [selectedId, setSelectedId] = useState(null)
  const [writtenCount, setWrittenCount] = useState(0)
  const [title, setTitle] = useState('')
  const [confirm, setConfirm] = useState(null)
  const confirmRef = useRef(null)
  confirmRef.current = confirm
  const [playbackError, setPlaybackError] = useState('')
  const [savedRows, setSavedRows] = useState([])
  const [listStatus, setListStatus] = useState('loading')
  const [listError, setListError] = useState('')
  const [failedThumbs, setFailedThumbs] = useState({})
  const [saveState, setSaveState] = useState('idle')
  const saveStateRef = useRef(saveState)
  saveStateRef.current = saveState
  const [saveError, setSaveError] = useState('')
  const saveLockRef = useRef(false)
  const idempotencyRef = useRef('')

  const recorder = useChaptersRecorder({ mode, maxSeconds, liveVideoRef })
  const { phase } = recorder
  const recorderRef = useRef(recorder)
  recorderRef.current = recorder
  const unsavedPhaseRef = useRef(phase)
  unsavedPhaseRef.current = phase
  const records = useMemo(() => {
    const saved = savedRows.map((row) => ({
      ...row,
      synthetic: false,
      durationSec: row.durationSec || Math.round((row.durationMs || 0) / 1000),
    }))
    if (!fixturePreview) return saved
    return [
      ...saved,
      ...CHAPTERS_DEVELOPMENT_FIXTURES.map((row) => ({ ...row, durationMs: row.durationSec * 1000 })),
    ]
  }, [savedRows, fixturePreview])
  const selected = useMemo(
    () => records.find((row) => row.id === selectedId) || null,
    [records, selectedId],
  )
  const grouped = useMemo(() => groupChaptersByMonth(records), [records])
  const elapsedSec = Math.floor(recorder.elapsedMs / 1000)
  const reviewingCapture = phase === 'review'
  const liveSession = chaptersSessionIsHeld(phase)
  const unsaved = chaptersHasUnsavedCapture(phase, saveState)
  const showingHistory = Boolean(selected) && !liveSession
  const wellStage = reviewingCapture
    ? 'review'
    : phase === 'recording' || phase === 'paused'
      ? 'capturing'
      : phase === 'preview' || phase === 'requesting'
        ? 'preview'
        : phase === 'error'
          ? 'error'
          : showingHistory
            ? 'playback'
            : 'idle'

  async function refreshSaved() {
    setListError('')
    const res = await fetch('/api/chapters', { credentials: 'same-origin' })
    if (!res.ok) {
      setListStatus('error')
      setListError('Your chapters could not be loaded just then.')
      return []
    }
    const rows = await res.json()
    const list = Array.isArray(rows) ? rows : []
    setSavedRows(list)
    setListStatus('ready')
    return list
  }

  useEffect(() => {
    let active = true
    refreshSaved().catch(() => {
      if (!active) return
      setSavedRows([])
      setListStatus('error')
      setListError('Your chapters could not be loaded just then.')
    })
    fetch('/api/journal', {
      credentials: 'same-origin',
      headers: journalClientHeaders(todayKey()),
    })
      .then(async (res) => {
        if (!res.ok) return []
        return res.json()
      })
      .then((rows) => {
        if (!active) return
        setWrittenCount(Array.isArray(rows) ? rows.length : 0)
      })
      .catch(() => {
        if (active) setWrittenCount(0)
      })
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    function onLeave(event) {
      if (!chaptersHasUnsavedCapture(phase, saveState)) return
      event.preventDefault()
      event.returnValue = ''
    }
    window.addEventListener('beforeunload', onLeave)
    return () => window.removeEventListener('beforeunload', onLeave)
  }, [phase])

  useEffect(() => {
    const onRoute = () => {
      if (!chaptersHasUnsavedCapture(unsavedPhaseRef.current, saveStateRef.current)) return
      const ok = window.confirm('This recording is only on this device and is not saved yet. Leave and discard it?')
      if (!ok) {
        router.events.emit('routeChangeError')
        throw new Error('abort chapters leave')
      }
      recorderRef.current.cleanup()
    }
    router.events.on('routeChangeStart', onRoute)
    return () => router.events.off('routeChangeStart', onRoute)
  }, [router.events])

  function requestMode(next) {
    if (next === mode) return
    if (unsaved) {
      setConfirm({
        kind: 'mode',
        next,
        title: 'Switch recording mode?',
        body: 'This unsaved recording will be discarded. It has not been saved to your account.',
        confirmLabel: 'Discard and switch',
      })
      return
    }
    if (liveSession) recorder.cleanup()
    setSelectedId(null)
    setMode(next)
  }

  function openCapture() {
    setSelectedId(null)
    setTitle('')
    setPlaybackError('')
    recorder.startPreview(mode)
  }

  function openHistory(item) {
    if (unsaved) {
      setConfirm({
        kind: 'history',
        item,
        title: 'Leave this recording?',
        body: 'Your captured chapter is only on this device. Opening another chapter will discard it.',
        confirmLabel: 'Discard and open',
      })
      return
    }
    if (liveSession) recorder.cleanup()
    setPlaybackError('')
    setSelectedId(item.id)
    if (typeof window !== 'undefined' && window.matchMedia('(max-width: 959px)').matches) {
      stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }

  function runConfirm(payload) {
    const next = payload || confirmRef.current
    confirmRef.current = null
    setConfirm(null)
    if (!next) return
    if (next.kind === 'discard' || next.kind === 'close') {
      recorder.discard()
      setTitle('')
      setSelectedId(null)
      setSaveState('idle')
      setSaveError('')
      idempotencyRef.current = ''
      return
    }
    if (next.kind === 'retake') {
      setTitle('')
      setSaveState('idle')
      setSaveError('')
      idempotencyRef.current = ''
      recorder.retake()
      return
    }
    if (next.kind === 'mode') {
      recorder.cleanup()
      setTitle('')
      setSelectedId(null)
      setMode(next.next)
      return
    }
    if (next.kind === 'history') {
      recorder.cleanup()
      setTitle('')
      setSelectedId(next.item.id)
      return
    }
    if (next.kind === 'delete') {
      deleteSaved(next.item)
    }
  }

  function closePreview() {
    if (unsaved) {
      setConfirm({
        kind: 'close',
        title: 'Discard this recording?',
        body: 'It is only on this device and has not been saved.',
        confirmLabel: 'Discard',
      })
      return
    }
    recorder.cleanup()
  }

  async function saveChapter() {
    if (saveLockRef.current || saveState === 'saving') return
    const capture = recorder.getCapture()
    if (!capture?.blob || !capture.blob.size) {
      setSaveError('Nothing is ready to save yet.')
      setSaveState('error')
      return
    }
    if (!idempotencyRef.current) {
      idempotencyRef.current = `ch_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`
    }
    saveLockRef.current = true
    setSaveState('saving')
    setSaveError('')
    try {
      const res = await fetch('/api/chapters', {
        method: 'POST',
        credentials: 'same-origin',
        headers: {
          'content-type': capture.mimeType || 'application/octet-stream',
          'x-parle-chapter-mode': capture.mode || mode,
          'x-parle-chapter-mime': capture.mimeType || '',
          'x-parle-duration-ms': String(capture.durationMs || 0),
          'x-parle-recorded-at': capture.recordedAt || new Date().toISOString(),
          'x-parle-title': encodeURIComponent(title.trim()),
          'x-parle-idempotency-key': idempotencyRef.current,
        },
        body: capture.blob,
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        setSaveState('error')
        setSaveError(
          res.status === 401 || res.status === 403
            ? 'Your session ended. This recording is still on this device. Sign in again to save it.'
            : (payload.error || 'Could not save this chapter. It is still on this device.'),
        )
        return
      }
      if ((capture.mode || mode) === 'video') {
        const still = (await captureStillFromVideoElement(reviewVideoRef.current).catch(() => null))
          || (await captureStillFromBlob(capture.blob).catch(() => null))
        if (still) await uploadChapterThumb(payload.id, still).catch(() => false)
      }
      await refreshSaved()
      setSaveState('saved')
      recorder.discard()
      setTitle('')
      idempotencyRef.current = ''
      setSelectedId(payload.id)
    } catch {
      setSaveState('error')
      setSaveError('Could not save this chapter. It is still on this device if you want to try again.')
    } finally {
      saveLockRef.current = false
    }
  }

  async function deleteSaved(item) {
    const wasSelected = selectedId === item.id
    if (wasSelected) setSelectedId(null)
    setPlaybackError('')
    pauseOtherMedia(null)
    const res = await fetch(`/api/chapters/${item.id}`, {
      method: 'DELETE',
      credentials: 'same-origin',
    })
    if (!res.ok) {
      setPlaybackError('This chapter could not be fully removed. Try again.')
      if (wasSelected) setSelectedId(item.id)
      return
    }
    setSavedRows((rows) => rows.filter((row) => row.id !== item.id))
    await refreshSaved()
  }

  return (
    <div
      className="parle-chapters"
      data-stage={wellStage}
      data-phase={phase}
      data-mode={mode}
      data-preview={fixturePreview ? 'fixtures' : 'empty'}
      data-bytes={recorder.byteSize || 0}
      data-save={saveState}
    >
      <header className="parle-chapters__chrome">
        <Link href="/dashboard" className="parle-chapters__back">
          <span className="parle-chapters__back-mark" aria-hidden>‹</span>
          Home
        </Link>
        <p className="parle-chapters__kicker">Private to you</p>
      </header>

      <div className="parle-chapters__layout">
        <section className="parle-chapters__stage" aria-label="Capture this moment">
          <header className="parle-chapters__intro">
            <h1 className="parle-chapters__title">Chapters.</h1>
            <p className="parle-chapters__lede">A little space for every version of you.</p>
          </header>

          <div className="parle-chapters__modes" role="radiogroup" aria-label="Recording mode">
            <button type="button" role="radio" aria-checked={mode === 'video'} className={mode === 'video' ? 'is-active' : ''} onClick={() => requestMode('video')}>
              Video
            </button>
            <button type="button" role="radio" aria-checked={mode === 'audio'} className={mode === 'audio' ? 'is-active' : ''} onClick={() => requestMode('audio')}>
              Audio only
            </button>
          </div>

          <div ref={stageRef} className="parle-chapters__well" data-mode={mode} data-stage={wellStage} data-phase={phase}>
            {confirm ? (
              <Confirm
                title={confirm.title}
                body={confirm.body}
                confirmLabel={confirm.confirmLabel}
                payload={confirm}
                onConfirm={runConfirm}
                onCancel={() => setConfirm(null)}
              />
            ) : (
              <AnimatePresence mode="wait">
                {showingHistory ? (
                  <motion.div key={`history-${selected.id}`} className="parle-chapters__playback" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring.gentle}>
                    {selected.synthetic ? (
                      <div className="parle-chapters__disc" style={{ '--preview-hue': selected.previewHue }} aria-hidden />
                    ) : selected.mode === 'audio' ? (
                      <div className="parle-chapters__audio-review">
                        <div className="parle-chapters__disc parle-chapters__disc--audio" aria-hidden>
                          <span className="parle-chapters__wave" />
                        </div>
                        <audio
                          className="parle-chapters__player"
                          src={`/api/chapters/${selected.id}/media`}
                          controls
                          preload="metadata"
                          controlsList="nodownload"
                          onPlay={(event) => pauseOtherMedia(event.currentTarget)}
                          onError={() => setPlaybackError('This chapter could not be played.')}
                        />
                      </div>
                    ) : selected.playable === false ? (
                      <p className="parle-chapters__notice" role="alert">This recording is no longer available to play.</p>
                    ) : (
                      <div className="parle-chapters__review-frame">
                        <video
                          className="parle-chapters__review-video"
                          src={`/api/chapters/${selected.id}/media`}
                          controls
                          playsInline
                          preload="metadata"
                          controlsList="nodownload"
                          onPlay={(event) => pauseOtherMedia(event.currentTarget)}
                          onError={() => setPlaybackError('This chapter could not be played.')}
                        />
                      </div>
                    )}
                    <p className="parle-chapters__status">{selected.synthetic ? 'Synthetic preview' : 'Saved · private'}</p>
                    <p className="parle-chapters__headline">{selected.title || formatChapterClock(selected.recordedAt).dateLabel || 'A private chapter'}</p>
                    <p className="parle-chapters__meta">
                      {formatChapterClock(selected.recordedAt).dateLabel}
                      {' · '}
                      {formatChapterClock(selected.recordedAt).timeLabel}
                      {' · '}
                      {formatChapterDuration(selected.durationSec)}
                      {' · '}
                      {selected.mode === 'audio' ? 'Audio' : 'Video'}
                    </p>
                    {playbackError ? <p className="parle-chapters__notice" role="alert">{playbackError}</p> : null}
                    {selected.synthetic ? (
                      <p className="parle-chapters__notice" role="status">
                        Development fixture. This is not a saved recording, and nothing is playing.
                      </p>
                    ) : (
                      <p className="parle-chapters__notice" role="status">
                        Only you can play this. It is not shared and it is not part of Chat.
                      </p>
                    )}
                    <div className="parle-chapters__actions">
                      <button type="button" className="parle-chapters__ghost" onClick={() => setSelectedId(null)}>
                        Back to capture
                      </button>
                      {selected.synthetic ? null : (
                        <button
                          type="button"
                          className="parle-chapters__ghost parle-chapters__ghost--danger"
                          onClick={() => setConfirm({
                            kind: 'delete',
                            item: selected,
                            title: 'Delete this chapter?',
                            body: 'This recording will be removed from your private library and from parlé’s stored Chapter files. Backups or host copies, if any, are outside that deletion.',
                            confirmLabel: 'Delete forever',
                          })}
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </motion.div>
                ) : reviewingCapture ? (
                  <motion.div key="review" className="parle-chapters__review" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring.gentle}>
                    <p className="parle-chapters__status">Review · not saved</p>
                    {mode === 'audio' ? (
                      <div className="parle-chapters__audio-review">
                        <div className="parle-chapters__disc parle-chapters__disc--live" aria-hidden />
                        <audio
                          className="parle-chapters__player"
                          src={recorder.objectUrl}
                          controls
                          controlsList="nodownload"
                          onPlay={(event) => {
                            pauseOtherMedia(event.currentTarget)
                            if (event.currentTarget.error) {
                              setPlaybackError('This recording could not be played in this browser.')
                            }
                          }}
                        />
                      </div>
                    ) : (
                      <div className="parle-chapters__review-frame">
                        <video
                          ref={reviewVideoRef}
                          className="parle-chapters__review-video"
                          src={recorder.objectUrl}
                          controls
                          playsInline
                          controlsList="nodownload"
                          onPlay={(event) => {
                            pauseOtherMedia(event.currentTarget)
                            if (event.currentTarget.error) {
                              setPlaybackError('This recording could not be played in this browser.')
                            }
                          }}
                        />
                      </div>
                    )}
                    <p className="parle-chapters__meta">
                      {formatChapterDuration(elapsedSec)}
                      {recorder.mimeType ? ` · ${recorder.mimeType.split(';')[0]}` : ''}
                    </p>
                    {playbackError ? <p className="parle-chapters__notice" role="alert">{playbackError}</p> : null}
                    <label className="parle-chapters__title-field">
                      <span>Title (optional)</span>
                      <input
                        type="text"
                        maxLength={80}
                        value={title}
                        onChange={(event) => setTitle(event.target.value)}
                        placeholder="A few words, if you want"
                      />
                    </label>
                    <p className="parle-chapters__notice" role="status">
                      {saveState === 'saving'
                        ? 'Saving privately to your account…'
                        : saveState === 'saved'
                          ? 'Saved privately.'
                          : 'This recording is only on this device until you choose Save.'}
                    </p>
                    {saveError ? <p className="parle-chapters__notice" role="alert">{saveError}</p> : null}
                    <div className="parle-chapters__actions">
                      <button
                        type="button"
                        className="parle-chapters__primary"
                        disabled={saveState === 'saving'}
                        onClick={saveChapter}
                      >
                        {saveState === 'saving' ? 'Saving…' : saveState === 'error' ? 'Try saving again' : 'Save'}
                      </button>
                      <button type="button" className="parle-chapters__ghost" disabled={saveState === 'saving'} onClick={() => setConfirm({ kind: 'retake', title: 'Record again?', body: 'This take will be discarded. It was never saved.', confirmLabel: 'Record again' })}>
                        Record again
                      </button>
                      <button type="button" className="parle-chapters__ghost parle-chapters__ghost--danger" disabled={saveState === 'saving'} onClick={() => setConfirm({ kind: 'discard', title: 'Discard this recording?', body: 'This take will be removed from this device. It was never saved to your account.', confirmLabel: 'Discard' })}>
                        Discard
                      </button>
                    </div>
                  </motion.div>
                ) : phase === 'error' ? (
                  <motion.div key="error" className="parle-chapters__capture" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                    <p className="parle-chapters__status">Could not record</p>
                    <p className="parle-chapters__notice" role="alert" data-error-kind={recorder.error?.kind || 'unavailable'}>
                      {recorder.error?.message}
                    </p>
                    <div className="parle-chapters__actions">
                      <button type="button" className="parle-chapters__ghost" onClick={() => recorder.startPreview(mode)}>
                        Try again
                      </button>
                      <button type="button" className="parle-chapters__ghost" onClick={() => recorder.cleanup()}>
                        Close
                      </button>
                    </div>
                  </motion.div>
                ) : phase === 'preview' || phase === 'requesting' || phase === 'recording' || phase === 'paused' ? (
                  <motion.div key="live" className="parle-chapters__capture" initial={{ opacity: 0, scale: 0.98 }} animate={{ opacity: 1, scale: 1 }} exit={{ opacity: 0 }} transition={spring.gentle}>
                    <div className={`parle-chapters__preview-frame${mode === 'audio' ? ' is-audio' : ''}${phase === 'recording' ? ' is-live' : ''}`}>
                      {mode === 'video' ? (
                        <video
                          ref={liveVideoRef}
                          className="parle-chapters__live-video"
                          autoPlay
                          muted
                          playsInline
                          aria-label={phase === 'recording' ? 'Live camera while recording' : 'Live camera preview'}
                        />
                      ) : (
                        <span className="parle-chapters__audio-pulse" aria-hidden />
                      )}
                    </div>
                    <p className="parle-chapters__rec" aria-live="polite">
                      {phase === 'recording' ? <span className="parle-chapters__rec-dot" /> : null}
                      {phase === 'requesting' && 'Asking for permission'}
                      {phase === 'preview' && (mode === 'audio' ? 'Microphone ready · not recording' : 'Camera ready · not recording')}
                      {phase === 'recording' && `Recording · ${formatChapterDuration(elapsedSec)} / ${formatChapterDuration(maxSeconds)}`}
                      {phase === 'paused' && `Paused · ${formatChapterDuration(elapsedSec)} / ${formatChapterDuration(maxSeconds)}`}
                    </p>
                    <p className="parle-chapters__notice" role="status">
                      {phase === 'preview' || phase === 'requesting'
                        ? 'Nothing is being recorded yet. Recording starts only when you choose Start.'
                        : 'This stays on your device. Nothing is uploaded.'}
                    </p>
                    <div className="parle-chapters__actions">
                      {phase === 'preview' ? (
                        <>
                          <button type="button" className="parle-chapters__primary" onClick={() => recorder.startRecording()}>
                            Start recording
                          </button>
                          <button type="button" className="parle-chapters__ghost" onClick={closePreview}>
                            Close
                          </button>
                        </>
                      ) : null}
                      {phase === 'recording' ? (
                        <>
                          {recorder.pauseAvailable ? (
                            <button type="button" className="parle-chapters__ghost" onClick={() => recorder.pause()}>
                              Pause
                            </button>
                          ) : null}
                          <button type="button" className="parle-chapters__primary" onClick={() => recorder.finish()}>
                            Finish
                          </button>
                        </>
                      ) : null}
                      {phase === 'paused' ? (
                        <>
                          <button type="button" className="parle-chapters__primary" onClick={() => recorder.resume()}>
                            Resume
                          </button>
                          <button type="button" className="parle-chapters__ghost" onClick={() => recorder.finish()}>
                            Finish
                          </button>
                        </>
                      ) : null}
                    </div>
                  </motion.div>
                ) : (
                  <motion.div key="idle" className="parle-chapters__idle" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={spring.gentle}>
                    <p className="parle-chapters__capture-kicker">Capture this moment.</p>
                    <button
                      type="button"
                      className="parle-chapters__logo-btn"
                      onClick={openCapture}
                      aria-label="Open camera or microphone preview. Recording starts only after you confirm."
                    >
                      <span className="parle-chapters__logo-halo" aria-hidden />
                      <ParleMark size={96} variant="default" title="parlé" />
                    </button>
                    <p className="parle-chapters__tap">Tap to record</p>
                    <p className="parle-chapters__whisper">No need to find the right words. Just be yourself.</p>
                    <p className="parle-chapters__notice parle-chapters__notice--quiet" role="status">
                      {recorder.supported
                        ? 'Your camera or microphone is used only after you tap. Nothing is uploaded until you choose Save. If the browser closes before a successful save, the unsaved recording can be lost.'
                        : 'This browser cannot record here. Try a recent Chrome, Edge, or Safari.'}
                    </p>
                  </motion.div>
                )}
              </AnimatePresence>
            )}
          </div>
        </section>

        <aside className="parle-chapters__timeline" aria-label="Your chapters">
          <header className="parle-chapters__timeline-head">
            <h2>Your chapters</h2>
            <p>Just for you. No audience, no judgement.</p>
          </header>

          {fixturePreview ? (
            <p className="parle-chapters__fixture-banner" role="note">
              Design preview · synthetic {CHAPTERS_FIXTURE_SOURCE.replace('-', ' ')}s. Not your recordings.
            </p>
          ) : null}

          {listStatus === 'loading' ? (
            <div className="parle-chapters__empty" role="status">
              <p className="parle-chapters__empty-title">Looking back…</p>
              <p>Your private chapters are arriving quietly.</p>
            </div>
          ) : listStatus === 'error' ? (
            <div className="parle-chapters__empty" role="alert">
              <p className="parle-chapters__empty-title">This timeline could not open</p>
              <p>{listError}</p>
              <button type="button" className="parle-chapters__ghost" onClick={() => { setListStatus('loading'); refreshSaved() }}>
                Try again
              </button>
            </div>
          ) : records.length === 0 ? (
            <div className="parle-chapters__empty">
              <p className="parle-chapters__empty-title">Your first chapter starts whenever you&apos;re ready.</p>
              <p>Nothing here is a streak or a task. Come back when you want to, and stay as long as you need.</p>
            </div>
          ) : (
            <ol className="parle-chapters__days">
              {grouped.map((group) => (
                <li key={group.key}>
                  <p className="parle-chapters__day">{group.label}</p>
                  <ul>
                    {group.items.map((item) => {
                      const clock = formatChapterClock(item.recordedAt)
                      const active = item.id === selectedId && showingHistory
                      const showPhoto = item.mode === 'video' && item.hasThumb && !item.synthetic && !failedThumbs[item.id]
                      return (
                        <li key={item.id}>
                          <button
                            type="button"
                            className={`parle-chapters__item${active ? ' is-active' : ''}`}
                            onClick={() => openHistory(item)}
                            aria-pressed={active}
                          >
                            {showPhoto ? (
                              <img
                                className="parle-chapters__thumb parle-chapters__thumb--photo"
                                src={`/api/chapters/${item.id}/thumb`}
                                alt=""
                                width={56}
                                height={56}
                                loading="lazy"
                                decoding="async"
                                onError={() => setFailedThumbs((map) => ({ ...map, [item.id]: true }))}
                              />
                            ) : (
                              <span
                                className={`parle-chapters__thumb parle-chapters__thumb--${item.mode}${item.mode === 'audio' ? ' is-audio-mark' : ' is-fallback'}`}
                                style={{ '--preview-hue': item.previewHue }}
                                aria-hidden
                              >
                                {item.mode === 'audio' ? <span className="parle-chapters__wave" /> : null}
                              </span>
                            )}
                            <span className="parle-chapters__item-copy">
                              <span className="parle-chapters__item-title">
                                {item.title || clock.dateLabel}
                              </span>
                              <span className="parle-chapters__item-meta">
                                {clock.dateLabel} · {clock.timeLabel} · {formatChapterDuration(item.durationSec)} · {item.mode === 'audio' ? 'Audio' : 'Video'}
                              </span>
                              {item.synthetic ? <span className="parle-chapters__item-flag">Synthetic preview</span> : null}
                            </span>
                          </button>
                        </li>
                      )
                    })}
                  </ul>
                </li>
              ))}
            </ol>
          )}

          {writtenCount > 0 ? (
            <p className="parle-chapters__archive">
              <Link href="/journal">Past writing</Link>
              <span>Earlier written pages stay private here if you want them.</span>
            </p>
          ) : null}
        </aside>
      </div>
    </div>
  )
}

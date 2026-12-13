import { useLayoutEffect, useRef } from 'react'
import { AnimatePresence, motion } from 'framer-motion'
import { ArrowUp, Mic, X } from 'lucide-react'
import { formatElapsed } from '../../lib/parle/voiceSession'
import { LIMITS } from '../../lib/security/sanitize'
import { cn } from '../../lib/cn'
import LivingSymbol from './LivingSymbol'
import { useSharedVoiceSession } from './useVoiceSession'

function RecordingControls({ listening, paused, disabled, compact, onCancel, onPause, onResume, onFinish }) {
  return (
    <div className={cn('parle-voice-controls', compact && 'parle-voice-controls--thread')} role="group" aria-label="Recording">
      <button
        type="button"
        className="parle-voice-pill parle-voice-pill--cancel"
        onClick={onCancel}
        disabled={disabled}
      >
        Cancel
      </button>
      <button
        type="button"
        className="parle-voice-pill parle-voice-pill--pause"
        onClick={listening ? onPause : onResume}
        disabled={disabled}
      >
        {listening ? 'Pause' : 'Resume'}
      </button>
      <button
        type="button"
        className="parle-voice-pill parle-voice-pill--done"
        onClick={(event) => {
          event.preventDefault()
          event.stopPropagation()
          onFinish()
        }}
        disabled={disabled || !(listening || paused)}
      >
        Done
      </button>
    </div>
  )
}

export function VoiceLayoutShell({ className, children, busy = false }) {
  const voice = useSharedVoiceSession()
  const recording =
    voice.session.status === 'requesting'
    || voice.session.status === 'listening'
    || voice.session.status === 'paused'
    || voice.session.closing
  const reviewing = voice.session.status === 'reviewing' || voice.session.status === 'transcribing'
  return (
    <div
      className={cn(
        className,
        recording && 'parle-chat-layout--voice-recording',
        reviewing && 'parle-chat-layout--voice-reviewing',
      )}
      aria-busy={busy || undefined}
    >
      {children}
    </div>
  )
}

export function VoiceEmptyHeading({ exiting, greeting }) {
  const voice = useSharedVoiceSession()
  const listening = voice.session.status === 'listening'
  const requesting = voice.session.status === 'requesting'
  const paused = voice.session.status === 'paused'
  const reviewing = voice.session.status === 'reviewing'
  const transcribing = voice.session.status === 'transcribing'
  const finishing = Boolean(voice.session.closing && listening)
  const recording = listening || paused || requesting
  if (reviewing) return null
  const title = transcribing
    ? 'Transcribing…'
    : finishing
      ? 'Finishing…'
      : requesting
        ? 'Waiting for microphone…'
        : listening
          ? "I'm listening."
          : paused
            ? 'Paused'
            : greeting || "What's on your mind?"

  return (
    <div className="parle-voice-heading">
      <h1
        className={cn(
          'parle-chat-empty-state__greeting',
          exiting && !recording && 'parle-chat-empty-state__greeting--exit',
        )}
      >
        {title}
      </h1>
      {listening || paused ? (
        <p className="parle-voice-heading__time" aria-live="polite">
          {formatElapsed(voice.session.elapsedMs)}
        </p>
      ) : null}
    </div>
  )
}

export function VoiceReviewPanel({
  session,
  modeControl,
  disabled,
  onContinue,
  onSend,
  onEdit,
  onCancel,
  onRetry,
}) {
  const count = String(session.committed || '').length
  const empty = !String(session.committed || '').trim()
  const canSend = !empty && !disabled
  const textRef = useRef(null)

  useLayoutEffect(() => {
    const el = textRef.current
    if (!el) return
    el.style.height = '0px'
    const next = empty ? 72 : Math.max(88, Math.min(el.scrollHeight, 220))
    el.style.height = `${next}px`
  }, [session.committed, empty])

  return (
    <motion.div
      className="parle-voice-review"
      initial={{ opacity: 0, y: 8 }}
      animate={{ opacity: 1, y: 0 }}
      exit={{ opacity: 0, y: 6 }}
      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
    >
      <LivingSymbol state="review" size={52} />
      <h1 className="parle-chat-empty-state__greeting parle-voice-review__title">Your message</h1>
      <p className="parle-voice-review__lead">Edit if you want. Nothing is sent until you press Send.</p>
      <div className="parle-voice-review__editor">
        <textarea
          ref={textRef}
          id="parle-voice-transcript"
          className={cn('parle-voice-review__text', empty && 'is-empty')}
          value={session.committed}
          onChange={(e) => onEdit(e.target.value)}
          placeholder={empty ? 'Nothing was captured. Record again, or write here.' : 'Your words will land here.'}
          disabled={disabled}
          aria-label="Edit your message"
        />
        <div className="parle-voice-review__editor-bar">
          {modeControl ? <div className="parle-voice-review__mode">{modeControl}</div> : <span />}
          <p className="parle-voice-review__counter" role="status">
            {count.toLocaleString()} / {LIMITS.chatMessage.toLocaleString()}
          </p>
        </div>
      </div>
      {session.error ? (
        <p className="parle-voice-review__note" role="alert">
          {session.error}
          {session.retryable && onRetry ? (
            <>
              {' '}
              <button type="button" className="parle-voice-review__retry" onClick={onRetry} disabled={disabled}>
                Try again
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      <div className="parle-voice-review__actions" role="group" aria-label="Review actions">
        <button type="button" className="parle-voice-review__continue" onClick={onContinue} disabled={disabled}>
          <Mic size={15} strokeWidth={1.9} aria-hidden />
          Record again
        </button>
        {onCancel ? (
          <button type="button" className="parle-voice-review__cancel" onClick={onCancel} disabled={disabled}>
            Cancel
          </button>
        ) : null}
        <button
          type="button"
          className="parle-voice-review__send"
          onClick={onSend}
          disabled={!canSend}
        >
          Send
          <ArrowUp size={16} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    </motion.div>
  )
}

export function VoiceHomeStage({
  modeControl,
  disabled,
  onSend,
}) {
  const voice = useSharedVoiceSession()
  const listening = voice.session.status === 'listening'
  const requesting = voice.session.status === 'requesting'
  const paused = voice.session.status === 'paused'
  const reviewing = voice.session.status === 'reviewing'
  const transcribing = voice.session.status === 'transcribing'
  const finishing = Boolean(voice.session.closing && (listening || paused))
  const recording = listening || paused || requesting
  const liveText = String(voice.transcript || '').trim()
  const waveLabel = finishing
    ? 'Finishing transcription'
    : requesting
      ? 'Waiting for microphone'
      : listening
        ? 'Pause recording'
        : paused
          ? 'Resume recording'
          : 'Tap to speak'
  const symbolState = finishing || transcribing
    ? 'thinking'
    : listening
      ? 'listening'
      : paused || requesting
        ? 'paused'
        : 'idle'

  const activateWave = async () => {
    if (finishing || requesting) return
    if (listening) {
      voice.pause()
      return
    }
    if (paused || reviewing) {
      await voice.resume()
      return
    }
    await voice.start()
  }

  const sendVoice = () => {
    const text = String(voice.session.committed || '').trim()
    if (!text) return
    const accepted = onSend?.({ text, images: [], origin: 'voice' })
    if (accepted === false) return
    voice.send()
  }

  if (transcribing) {
    return (
      <div className="parle-voice-home" role="status" aria-live="polite">
        <div className="parle-voice-home__wave-wrap">
          <LivingSymbol state="thinking" size={220} label="Transcribing" />
        </div>
      </div>
    )
  }

  if (reviewing) {
    return (
      <AnimatePresence mode="wait">
        <VoiceReviewPanel
          key="review"
          session={voice.session}
          modeControl={modeControl}
          disabled={disabled}
          onContinue={voice.resume}
          onSend={sendVoice}
          onEdit={voice.edit}
          onCancel={voice.cancel}
          onRetry={voice.retry}
        />
      </AnimatePresence>
    )
  }

  return (
    <div className="parle-voice-home">
      <div className="parle-voice-home__wave-wrap">
        <LivingSymbol
          state={symbolState}
          amplitude={recording ? voice.amplitude : 0.36}
          interactive
          size={220}
          disabled={disabled || !voice.available}
          label={waveLabel}
          onActivate={activateWave}
          testId="parle-voice-wave"
        />
      </div>
      {!recording && !finishing ? (
        <p className="parle-voice-home__caption">
          {voice.available
            ? 'Tap to speak. You can edit before sending.'
            : `${voice.unavailableReason || 'Voice needs Chrome, Edge, or Safari on this device.'} You can still type.`}
        </p>
      ) : null}

      {requesting ? (
        <p className="parle-voice-status" role="status">
          <span className="parle-voice-status__dot" />
          Allow the microphone to speak. You can still type instead.
        </p>
      ) : null}

      {listening || paused || finishing ? (
        <p className="parle-voice-live" aria-live="polite">
          {finishing
            ? 'Wrapping up what I heard…'
            : liveText
              ? liveText
              : listening
                ? 'Speak when you are ready. Pauses are okay.'
                : 'Paused. Nothing was sent.'}
        </p>
      ) : null}

      {listening || paused ? (
        <p className="parle-voice-privacy" role="note">
          {voice.session.notice || voice.disclosure}
        </p>
      ) : null}

      {recording && !requesting && !finishing ? (
        <div className="parle-voice-home__controls">
          <RecordingControls
            listening={listening}
            paused={paused}
            disabled={disabled}
            onCancel={voice.cancel}
            onPause={voice.pause}
            onResume={voice.resume}
            onFinish={voice.finish}
          />
        </div>
      ) : null}

      {requesting || finishing ? (
        <div className="parle-voice-home__controls">
          <button type="button" className="parle-voice-pill parle-voice-pill--cancel" onClick={voice.cancel} disabled={disabled}>
            Cancel
          </button>
        </div>
      ) : null}

      {voice.session.error && !reviewing ? (
        <p className="parle-voice-home__error" role="alert">
          {voice.session.error} You can type instead.
        </p>
      ) : null}
      <span className="sr-only">
        {listening ? 'Microphone is recording' : requesting ? 'Waiting for microphone permission' : 'Microphone is off'}
      </span>
    </div>
  )
}

function ThreadReviewEditor({ session, disabled, onContinue, onSend, onEdit, onCancel, onRetry }) {
  const count = String(session.committed || '').length
  const canSend = Boolean(String(session.committed || '').trim()) && !disabled
  const textRef = useRef(null)

  useLayoutEffect(() => {
    const el = textRef.current
    if (!el) return
    el.style.height = '0px'
    el.style.height = `${Math.max(72, Math.min(el.scrollHeight, 160))}px`
  }, [session.committed])

  return (
    <div className="parle-voice-thread-review" role="region" aria-label="Review voice message">
      <div className="parle-voice-thread-review__bar">
        <p className="parle-voice-thread-review__label">
          <Mic size={14} strokeWidth={2.2} aria-hidden />
          Review voice message
        </p>
        <button
          type="button"
          className="parle-voice-thread-review__close"
          onClick={onCancel}
          disabled={disabled}
          aria-label="Cancel recording"
        >
          <X size={16} strokeWidth={2.2} />
        </button>
      </div>
      <textarea
        ref={textRef}
        className="parle-voice-thread-review__text"
        value={session.committed}
        onChange={(e) => onEdit(e.target.value)}
        placeholder="Your words will land here."
        disabled={disabled}
        aria-label="Edit your message"
      />
      <p className="parle-voice-thread-review__counter" role="status">
        {count.toLocaleString()} / {LIMITS.chatMessage.toLocaleString()}
      </p>
      {session.error ? (
        <p className="parle-voice-thread-review__note" role="alert">
          {session.error}
          {session.retryable && onRetry ? (
            <>
              {' '}
              <button type="button" className="parle-voice-review__retry" onClick={onRetry} disabled={disabled}>
                Try again
              </button>
            </>
          ) : null}
        </p>
      ) : null}
      <div className="parle-voice-thread-review__actions">
        <button type="button" className="parle-voice-review__continue" onClick={onContinue} disabled={disabled}>
          <span className="parle-voice-review__wave-icon" aria-hidden>
            <LivingSymbol state="idle" size={22} />
          </span>
          Record again
        </button>
        <button type="button" className="parle-voice-review__send" onClick={onSend} disabled={!canSend}>
          Send
          <ArrowUp size={16} strokeWidth={2.4} aria-hidden />
        </button>
      </div>
    </div>
  )
}

export function VoiceThreadListen({ disabled, onSendVoice }) {
  const voice = useSharedVoiceSession()
  const listening = voice.session.status === 'listening'
  const requesting = voice.session.status === 'requesting'
  const paused = voice.session.status === 'paused'
  const reviewing = voice.session.status === 'reviewing'
  const transcribing = voice.session.status === 'transcribing'
  const finishing = Boolean(voice.session.closing && (listening || paused))

  if (!voice.active) return null

  if (transcribing) {
    return (
      <div className="parle-voice-thread-record" role="status" aria-live="polite">
        <LivingSymbol state="thinking" size={88} label="Transcribing" />
        <p className="parle-voice-thread-record__status">Transcribing...</p>
      </div>
    )
  }

  if (reviewing) {
    return (
      <ThreadReviewEditor
        session={voice.session}
        disabled={disabled}
        onContinue={voice.resume}
        onSend={onSendVoice}
        onEdit={voice.edit}
        onCancel={voice.cancel}
        onRetry={voice.retry}
      />
    )
  }

  const activateWave = () => {
    if (listening) voice.pause()
    else voice.resume()
  }

  return (
    <div className="parle-voice-thread-record" role="region" aria-label="Voice recording">
        <LivingSymbol
          state={listening ? 'listening' : 'paused'}
          amplitude={voice.amplitude}
          interactive
          size={96}
          disabled={disabled}
          label={listening ? 'Pause recording' : 'Resume recording'}
          onActivate={activateWave}
        />
      <p className="parle-voice-thread-record__status" aria-live="polite">
        {finishing
          ? 'Finishing…'
          : requesting
            ? 'Waiting for microphone…'
            : listening
              ? "I'm listening."
              : 'Paused'}
      </p>
      <p className="parle-voice-thread-record__time">{formatElapsed(voice.session.elapsedMs)}</p>
      {listening && String(voice.transcript || '').trim() ? (
        <p className="parle-voice-live parle-voice-live--thread">{voice.transcript}</p>
      ) : null}
      <RecordingControls
        listening={listening}
        paused={paused}
        disabled={disabled}
        compact
        onCancel={voice.cancel}
        onPause={voice.pause}
        onResume={voice.resume}
        onFinish={voice.finish}
      />
      {voice.session.error ? (
        <p className="parle-voice-thread-review__note" role="alert">
          {voice.session.error}
        </p>
      ) : null}
    </div>
  )
}

export function ThinkingWave() {
  return (
    <div className="parle-chat-msg parle-chat-msg--assistant parle-chat-msg--thinking" role="status" aria-live="polite">
      <LivingSymbol state="thinking" size={36} />
      <p className="parle-think-label">Thinking...</p>
    </div>
  )
}

export default function VoiceListenSession() {
  return null
}

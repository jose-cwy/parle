import { useEffect, useRef, useState } from 'react'
import { Bookmark, Copy, SlidersHorizontal } from 'lucide-react'
import { cn } from '../../../lib/cn'
import MessageFeedbackActions from '../MessageFeedbackActions'
import { PREFERENCE_ACTIONS } from '../../../lib/parle/canvasView'
import { findSavedMoment, removeMoment, resolveMomentSaveText, saveMoment } from '../../../lib/parle/momentsStore'

export default function CanvasAssistantActions({
  messageId,
  modeId,
  isAuthed,
  disabled,
  incomplete = false,
  text,
  conversationId,
  onPreference,
}) {
  const [copied, setCopied] = useState(false)
  const [savedId, setSavedId] = useState(null)
  const [busy, setBusy] = useState(false)
  const [status, setStatus] = useState('')
  const [error, setError] = useState('')
  const [prefsOpen, setPrefsOpen] = useState(false)
  const prefsRef = useRef(null)
  const actions = PREFERENCE_ACTIONS(modeId)

  useEffect(() => {
    if (!prefsOpen || !prefsRef.current) return undefined
    const frame = window.requestAnimationFrame(() => {
      const rail = prefsRef.current
      const scroller = rail?.closest('.parle-chat-main__scroll')
      const shell = document.querySelector('.haven-shell__content')
      if (shell) shell.scrollTop = 0
      if (!rail || !scroller) return
      const railBox = rail.getBoundingClientRect()
      const composer = document.querySelector('.parle-chat-main__bottom-fixed')
      const visibleBottom = composer
        ? composer.getBoundingClientRect().top
        : scroller.getBoundingClientRect().bottom
      if (railBox.bottom > visibleBottom - 8) {
        scroller.scrollTop += railBox.bottom - visibleBottom + 16
      }
    })
    return () => window.cancelAnimationFrame(frame)
  }, [prefsOpen])
  const value = String(text || '').trim()
  const saveLocked = Boolean(disabled || incomplete || busy || !value)

  useEffect(() => {
    let active = true
    findSavedMoment({ isAuthed, text: value, conversationId })
      .then((row) => {
        if (active && row?.id) setSavedId(row.id)
      })
      .catch(() => {})
    return () => {
      active = false
    }
  }, [isAuthed, value, conversationId])

  async function copy() {
    if (!value) return
    try {
      await navigator.clipboard.writeText(value)
      setCopied(true)
      setError('')
      window.setTimeout(() => setCopied(false), 1600)
    } catch {
      setError('Could not copy this reply.')
    }
  }

  async function toggleSave() {
    if (saveLocked) return
    setError('')
    setBusy(true)
    try {
      if (savedId) {
        const ok = await removeMoment({ isAuthed, id: savedId })
        if (!ok) throw new Error('Could not remove this Moment.')
        setSavedId(null)
        setStatus('Removed from Moments')
      } else {
        const selection = typeof window !== 'undefined' ? String(window.getSelection?.()?.toString?.() || '') : ''
        const resolved = resolveMomentSaveText(value, selection)
        const moment = await saveMoment({
          isAuthed,
          text: resolved.text,
          conversationId,
          source: resolved.source,
        })
        if (!moment?.id) throw new Error('Could not save this Moment. Try again.')
        setSavedId(moment.id)
        setStatus(resolved.source === 'excerpt' ? 'Kept this passage' : 'Kept in Moments')
      }
      window.setTimeout(() => setStatus(''), 2200)
    } catch (err) {
      setError(err?.message || 'Could not save this Moment. Try again.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="parle-canvas-actions">
      <button type="button" className="parle-canvas-iconbtn" onClick={copy} aria-label={copied ? 'Copied' : 'Copy reply'}>
        <Copy size={16} strokeWidth={1.75} />
      </button>
      <button
        type="button"
        className={cn('parle-canvas-iconbtn', savedId && 'parle-canvas-iconbtn--saved')}
        onClick={toggleSave}
        disabled={saveLocked}
        aria-pressed={Boolean(savedId)}
        aria-label={
          incomplete
            ? 'Wait until the reply finishes before keeping it'
            : savedId
              ? 'Remove from Moments'
              : 'Save to Moments'
        }
        title={
          incomplete
            ? 'Wait until this reply finishes'
            : savedId
              ? 'Kept in Moments'
              : 'Keep this'
        }
      >
        <Bookmark size={16} strokeWidth={savedId ? 2.2 : 1.75} fill={savedId ? 'currentColor' : 'none'} />
      </button>
      <MessageFeedbackActions messageId={messageId} modeId={modeId} isAuthed={isAuthed} disabled={disabled} />
      <button
        type="button"
        className="parle-canvas-iconbtn"
        onClick={() => setPrefsOpen((open) => !open)}
        aria-expanded={prefsOpen}
        aria-label="Response preferences"
      >
        <SlidersHorizontal size={16} strokeWidth={1.75} />
      </button>
      {status ? <span className="parle-canvas-actions__status" role="status">{status}</span> : null}
      {error ? (
        <span className="parle-canvas-actions__error" role="alert">
          {error}{' '}
          <button type="button" className="parle-canvas-actions__retry" onClick={toggleSave}>
            Try again
          </button>
        </span>
      ) : null}
      {prefsOpen ? (
        <div className="parle-mode-rail" ref={prefsRef}>
          {actions.map((action) => (
            <button
              key={action.id}
              type="button"
              disabled={disabled}
              onClick={() => {
                setPrefsOpen(false)
                onPreference?.(action)
              }}
            >
              {action.label}
            </button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

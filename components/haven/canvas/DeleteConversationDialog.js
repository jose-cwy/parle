import { useEffect, useState } from 'react'
import { Trash2, X } from 'lucide-react'

export default function DeleteConversationDialog({
  open,
  onCancel,
  onConfirm,
  title,
  meta,
  momentsCount = 0,
  guest = false,
}) {
  const [keepMoments, setKeepMoments] = useState(false)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (!open) return
    setKeepMoments(false)
    setBusy(false)
    setError('')
  }, [open])

  if (!open) return null
  const hasMoments = Number(momentsCount) > 0

  async function submit(event) {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setError('')
    const result = await onConfirm(hasMoments ? keepMoments : false)
    if (result?.ok === false) {
      setError(result.error || 'Could not delete this conversation. Try again.')
      setBusy(false)
      return
    }
    setBusy(false)
  }

  return (
    <div className="parle-canvas-dialog" role="presentation">
      <form
        className="parle-canvas-dialog__card"
        role="dialog"
        aria-modal="true"
        aria-labelledby="parle-delete-title"
        onSubmit={submit}
      >
        <button type="button" className="parle-canvas-dialog__close" onClick={onCancel} aria-label="Close">
          <X size={16} />
        </button>
        <span className="parle-canvas-dialog__icon" aria-hidden>
          <Trash2 size={18} />
        </span>
        <h2 id="parle-delete-title">Delete conversation?</h2>
        <div className="parle-canvas-dialog__summary">
          <strong>{title || 'Untitled conversation'}</strong>
          {meta ? <span>{meta}</span> : null}
        </div>
        <p className="parle-canvas-dialog__copy">
          {guest
            ? 'This conversation will be removed from this browser. Server-side guest records and copies already processed by the AI provider are not deleted.'
            : 'This conversation will be removed from your chat list. Encrypted message records can remain on parlé’s servers until the account is deleted. Remembered notes are not removed.'}
        </p>
        {hasMoments ? (
          <div className="parle-canvas-dialog__choices">
            <p>
              {momentsCount} saved {momentsCount === 1 ? 'Moment' : 'Moments'} in this conversation.
            </p>
            <button
              type="button"
              className={!keepMoments ? 'is-selected' : ''}
              onClick={() => setKeepMoments(false)}
            >
              <strong>Delete conversation and Moments</strong>
              <span>{guest ? 'Remove both from this browser.' : 'Remove both from this account. Conversation records can remain until the account is deleted.'}</span>
            </button>
            <button
              type="button"
              className={keepMoments ? 'is-selected' : ''}
              onClick={() => setKeepMoments(true)}
            >
              <strong>Keep my Moments</strong>
              <span>Keep saved words without the original conversation.</span>
            </button>
          </div>
        ) : null}
        {error ? (
          <p className="parle-canvas-actions__error" role="alert">
            {error}
          </p>
        ) : null}
        <div className="parle-canvas-dialog__actions">
          <button type="button" className="parle-canvas-dialog__cancel" onClick={onCancel} disabled={busy}>
            Cancel
          </button>
          <button type="submit" className="parle-canvas-dialog__delete" disabled={busy}>
            {busy ? 'Deleting…' : 'Delete conversation'}
          </button>
        </div>
      </form>
    </div>
  )
}

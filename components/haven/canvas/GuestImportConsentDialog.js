import { useEffect, useRef } from 'react'
import { AnimatePresence, motion, useReducedMotion } from 'framer-motion'
import { FolderDown, X } from 'lucide-react'

export default function GuestImportConsentDialog({
  open,
  conversationCount = 0,
  momentCount = 0,
  busy = false,
  error = '',
  result = null,
  onImport,
  onDefer,
  onClose,
}) {
  const reduceMotion = useReducedMotion()
  const titleRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    titleRef.current?.focus()
    function onKey(event) {
      if (event.key === 'Escape' && !busy) onClose?.()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open, busy, onClose])

  const chats = Number(conversationCount) || 0
  const moments = Number(momentCount) || 0
  const importedChats = Number(result?.importedConversations) || 0
  const importedMoments = Number(result?.importedMoments) || 0
  const failed = Array.isArray(result?.failed) ? result.failed.length : 0
  const done = Boolean(result?.ok)

  return (
    <AnimatePresence>
      {open ? (
        <div className="parle-canvas-dialog" role="presentation">
          <motion.div
            className="parle-canvas-dialog__card"
            role="dialog"
            aria-modal="true"
            aria-labelledby="parle-guest-import-title"
            aria-describedby="parle-guest-import-copy"
            initial={reduceMotion ? false : { opacity: 0, y: 12, scale: 0.98 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduceMotion ? { opacity: 0 } : { opacity: 0, y: 8, scale: 0.98 }}
            transition={{ duration: 0.22, ease: [0.22, 1, 0.36, 1] }}
          >
            <button
              type="button"
              className="parle-canvas-dialog__close"
              onClick={onClose}
              aria-label="Close"
              disabled={busy}
            >
              <X size={16} />
            </button>
            <span className="parle-canvas-dialog__icon" aria-hidden>
              <FolderDown size={18} />
            </span>
            <h2 id="parle-guest-import-title" ref={titleRef} tabIndex={-1}>
              {done ? 'Conversations imported' : 'Keep your conversations?'}
            </h2>
            {done ? (
              <p id="parle-guest-import-copy" className="parle-canvas-dialog__copy">
                {importedChats
                  ? `${importedChats} ${importedChats === 1 ? 'conversation is' : 'conversations are'} now in your account history.`
                  : 'Nothing new needed to be copied.'}
                {' '}
                {importedMoments
                  ? `${importedMoments} ${importedMoments === 1 ? 'Moment was' : 'Moments were'} saved with them.`
                  : moments
                    ? 'Linked Moments on this browser were included when they matched an imported chat.'
                    : ''}
                {' '}
                Copies still remain on this browser until you delete them.
                {failed ? ' Some items could not be copied. You can retry from Settings.' : ''}
              </p>
            ) : (
              <>
                <p id="parle-guest-import-copy" className="parle-canvas-dialog__copy">
                  {chats === 1
                    ? '1 conversation is stored on this browser.'
                    : `${chats} conversations are stored on this browser.`}
                  {' '}
                  Importing saves them to your account so you can open them on this login.
                  The local copies are not added to the account unless you choose Import conversations.
                  Earlier guest messages were already processed to generate replies.
                </p>
                {moments > 0 ? (
                  <p className="parle-canvas-dialog__copy">
                    {moments === 1 ? '1 saved Moment' : `${moments} saved Moments`} on this browser
                    will be included, keeping their links when the original conversation is imported.
                    Detached Moments stay saved without a live chat.
                  </p>
                ) : (
                  <p className="parle-canvas-dialog__copy">
                    No Moments are waiting on this browser.
                  </p>
                )}
              </>
            )}
            {error ? (
              <p className="parle-canvas-actions__error" role="alert">
                {error}
              </p>
            ) : null}
            <div className="parle-canvas-dialog__actions">
              {done ? (
                <button type="button" className="parle-canvas-dialog__confirm" onClick={onClose}>
                  Done
                </button>
              ) : (
                <>
                  <button
                    type="button"
                    className="parle-canvas-dialog__cancel"
                    onClick={onDefer}
                    disabled={busy}
                  >
                    Not now
                  </button>
                  <button
                    type="button"
                    className="parle-canvas-dialog__confirm"
                    onClick={onImport}
                    disabled={busy || chats + moments === 0}
                  >
                    {busy ? 'Importing…' : 'Import conversations'}
                  </button>
                </>
              )}
            </div>
          </motion.div>
        </div>
      ) : null}
    </AnimatePresence>
  )
}

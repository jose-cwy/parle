import { useEffect, useRef, useState } from 'react'
import { Shield } from 'lucide-react'

export default function GuestPrivacyNote() {
  const [open, setOpen] = useState(false)
  const wrapRef = useRef(null)

  useEffect(() => {
    if (!open) return undefined
    function onPointer(event) {
      if (!wrapRef.current?.contains(event.target)) setOpen(false)
    }
    function onKey(event) {
      if (event.key === 'Escape') setOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [open])

  return (
    <div className="parle-chat-sidebar__privacy-wrap" ref={wrapRef}>
      <button
        type="button"
        className="parle-chat-sidebar__privacy-trigger"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <Shield size={12} strokeWidth={2} aria-hidden />
        Guest privacy
      </button>
      {open ? (
        <div className="parle-chat-sidebar__privacy-pop" role="dialog" aria-label="Guest privacy">
          <p>Guest chat history stays in this browser. Sending a message also sends it to parlé and an AI provider so a reply can be generated.</p>
          <p>Guest Moments stay in this browser without application-level encryption and are not synced.</p>
          <p>Clearing chats here removes the local history. It does not delete every server record. There is no public feed.</p>
        </div>
      ) : null}
    </div>
  )
}

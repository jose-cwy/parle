import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Info, X } from 'lucide-react'
import { cn } from '../../../lib/cn'

export const PRIVACY_SECTIONS = [
  {
    id: 'privacy',
    title: 'Your privacy',
    items: [
      'Guest chat history is stored in this browser. It is not encrypted by parlé.',
      'Sending a message also sends it to parlé’s servers and an AI provider to generate a reply.',
      'parlé may keep an encrypted server-side guest record. Clearing chats here does not delete that record.',
      'Guest chats are not copied into an account unless you later choose to import them.',
      'Guest Moments stay in this browser without application-level encryption and are not synced.',
      'Browser speech recognition may send audio to a third party. This is not guaranteed on-device processing.',
      'parlé does not save microphone recordings.',
      'There is no public feed. Guest use is not anonymous.',
    ],
  },
  {
    id: 'safety',
    title: 'Safety',
    items: [
      'parlé is not an emergency or crisis service.',
      'If you need urgent help, contact local emergency services. In Singapore that is 995, SOS 1767, or mindline 1771.',
    ],
  },
]

export const PRIVACY_SPACE_LINES = PRIVACY_SECTIONS.flatMap((section) => section.items)

function isNarrowViewport() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(max-width: 767px)').matches
}

function placePanel(trigger, panel) {
  if (!trigger || !panel) return
  const rect = trigger.getBoundingClientRect()
  const pad = 12
  const gap = 10
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(340, Math.max(280, vw - pad * 2))
  panel.style.boxSizing = 'border-box'
  panel.style.width = `${width}px`
  panel.style.maxWidth = `${vw - pad * 2}px`

  const height = panel.offsetHeight
  const sidebar = trigger.closest('.parle-chat-sidebar')
  const contentLeft = sidebar
    ? sidebar.getBoundingClientRect().right + 10
    : rect.left + rect.width / 2 - width / 2
  let left = contentLeft
  if (left + width > vw - pad) left = vw - pad - width
  if (left < pad) left = pad

  let top = rect.top - height - gap
  if (top < pad) top = rect.bottom + gap
  if (top + height > vh - pad) top = Math.max(pad, vh - pad - height)

  panel.style.left = `${Math.round(left)}px`
  panel.style.top = `${Math.round(top)}px`

  const box = panel.getBoundingClientRect()
  if (box.right > vw - pad) {
    panel.style.left = `${Math.max(pad, Math.round(vw - pad - box.width))}px`
  }
  if (box.left < pad) panel.style.left = `${pad}px`
  if (box.bottom > vh - pad) {
    panel.style.top = `${Math.max(pad, Math.round(vh - pad - box.height))}px`
  }
}

function PrivacyPanel({
  titleId,
  sheet,
  panelRef,
  onClose,
  labelledBy,
  onClearGuestConversations,
  guestPersistenceMode,
}) {
  return (
    <div
      ref={panelRef}
      className={cn('parle-privacy-space__pop', sheet && 'parle-privacy-space__pop--sheet')}
      role="dialog"
      aria-modal="true"
      aria-labelledby={titleId}
      tabIndex={-1}
    >
      <div className="parle-privacy-space__pop-head">
        <h2 id={titleId}>{labelledBy}</h2>
        {sheet ? (
          <button type="button" className="parle-privacy-space__close" onClick={onClose} aria-label="Close">
            <X size={16} strokeWidth={1.75} aria-hidden />
          </button>
        ) : null}
      </div>
      {PRIVACY_SECTIONS.map((section) => (
        <section key={section.id} className="parle-privacy-space__section" aria-labelledby={`${titleId}-${section.id}`}>
          <h3 id={`${titleId}-${section.id}`}>{section.title}</h3>
          <ul>
            {section.items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </section>
      ))}
      {onClearGuestConversations ? (
        <section className="parle-privacy-space__section" aria-labelledby={`${titleId}-retention`}>
          <h3 id={`${titleId}-retention`}>This device</h3>
          <ul>
            {guestPersistenceMode === 'memory' ? (
              <li>This browser cannot keep guest chats after the tab closes.</li>
            ) : null}
            <li>You can delete one conversation from its menu, or clear all guest chats on this device.</li>
          </ul>
          <button
            type="button"
            className="parle-privacy-space__clear"
            onClick={() => {
              onClearGuestConversations()
              onClose()
            }}
          >
            Clear guest conversations on this device
          </button>
        </section>
      ) : null}
    </div>
  )
}

export default function PrivacySpaceNote({
  label = 'Private space',
  iconOnly = false,
  className,
  onClearGuestConversations,
  guestPersistenceMode,
}) {
  const [open, setOpen] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [sheet, setSheet] = useState(false)
  const wrapRef = useRef(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const titleId = useId()

  useEffect(() => {
    setMounted(true)
  }, [])

  useEffect(() => {
    if (!open) return undefined
    function syncSheet() {
      setSheet(isNarrowViewport())
    }
    syncSheet()
    window.addEventListener('resize', syncSheet)
    return () => window.removeEventListener('resize', syncSheet)
  }, [open])

  useLayoutEffect(() => {
    if (!open || sheet) return undefined
    function update() {
      placePanel(triggerRef.current, panelRef.current)
    }
    update()
    const frame = window.requestAnimationFrame(update)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    return () => {
      window.cancelAnimationFrame(frame)
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
    }
  }, [open, sheet])

  useEffect(() => {
    if (!open) return undefined
    const previous = document.activeElement
    const frame = window.requestAnimationFrame(() => {
      panelRef.current?.focus()
    })

    function onPointer(event) {
      const target = event.target
      if (wrapRef.current?.contains(target)) return
      if (panelRef.current?.contains(target)) return
      setOpen(false)
    }

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        setOpen(false)
        return
      }
      if (event.key !== 'Tab' || !panelRef.current) return
      const focusable = panelRef.current.querySelectorAll(
        'button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
      const list = [panelRef.current, ...focusable]
      if (!list.length) return
      const first = list[0]
      const last = list[list.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      window.cancelAnimationFrame(frame)
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
      if (previous && typeof previous.focus === 'function') previous.focus()
    }
  }, [open])

  const trigger = iconOnly ? (
    <button
      ref={triggerRef}
      type="button"
      className="parle-privacy-space__icon"
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? titleId : undefined}
      aria-label="Privacy and safety details"
      onClick={() => {
        setSheet(isNarrowViewport())
        setOpen((value) => !value)
      }}
    >
      <Info size={13} strokeWidth={2} aria-hidden />
    </button>
  ) : (
    <button
      ref={triggerRef}
      type="button"
      className="parle-privacy-space__trigger"
      aria-expanded={open}
      aria-haspopup="dialog"
      aria-controls={open ? titleId : undefined}
      onClick={() => {
        setSheet(isNarrowViewport())
        setOpen((value) => !value)
      }}
    >
      <span>{label}</span>
      <Info size={13} strokeWidth={2} aria-hidden />
    </button>
  )

  return (
    <div className={cn('parle-privacy-space', className)} ref={wrapRef}>
      {trigger}
      {mounted && open
        ? createPortal(
            <div
              className={cn('parle-privacy-space__layer', sheet && 'parle-privacy-space__layer--sheet')}
              style={{ zIndex: 10000 }}
            >
              {sheet ? (
                <button
                  type="button"
                  className="parle-privacy-space__backdrop"
                  aria-label="Close privacy details"
                  onClick={() => setOpen(false)}
                />
              ) : null}
              <PrivacyPanel
                titleId={titleId}
                sheet={sheet}
                panelRef={panelRef}
                onClose={() => setOpen(false)}
                labelledBy="Privacy and safety"
                onClearGuestConversations={onClearGuestConversations}
                guestPersistenceMode={guestPersistenceMode}
              />
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

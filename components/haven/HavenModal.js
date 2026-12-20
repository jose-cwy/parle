import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { cn } from '../../lib/cn'

const FOCUSABLE =
  'a[href], button:not([disabled]), textarea:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])'

export default function HavenModal({ children, onClose, small, labelledBy }) {
  const dialogRef = useRef(null)
  const restoreRef = useRef(null)

  useEffect(() => {
    restoreRef.current = document.activeElement
    const previousOverflow = document.body.style.overflow
    document.body.style.overflow = 'hidden'

    const node = dialogRef.current
    const focusables = () =>
      [...(node?.querySelectorAll(FOCUSABLE) || [])].filter((el) => {
        if (el.hasAttribute('disabled')) return false
        const style = window.getComputedStyle(el)
        return style.display !== 'none' && style.visibility !== 'hidden'
      })

    const start = focusables()[0] || node
    start?.focus()

    function onKey(event) {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
        return
      }
      if (event.key !== 'Tab') return
      const list = focusables()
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

    window.addEventListener('keydown', onKey)
    return () => {
      window.removeEventListener('keydown', onKey)
      document.body.style.overflow = previousOverflow
      const restore = restoreRef.current
      if (restore && document.contains(restore) && typeof restore.focus === 'function') {
        restore.focus()
        return
      }
      const fallback =
        document.querySelector('[aria-label="Account menu"]')
        || document.querySelector('button[aria-label="Settings"]')
      if (fallback && typeof fallback.focus === 'function') fallback.focus()
    }
  }, [onClose])

  if (typeof document === 'undefined') return null

  return createPortal(
    <div
      className="haven-modal-layer"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={labelledBy}
        tabIndex={-1}
        onClick={(event) => event.stopPropagation()}
        className={cn(
          'paper haven-modal-dialog',
          small ? 'haven-modal-dialog--small' : 'haven-modal-dialog--wide',
        )}
        style={{ animation: 'haven-rise 240ms cubic-bezier(.2,.7,.2,1)' }}
      >
        {children}
      </div>
    </div>,
    document.body,
  )
}

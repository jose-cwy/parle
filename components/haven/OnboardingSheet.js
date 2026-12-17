import { useEffect } from 'react'
import { motion, useReducedMotion } from 'framer-motion'
import { ONBOARDING_OPTIONS } from '../../lib/parle/onboarding'

export default function OnboardingSheet({ open, onSelect, onSkip, docked = false }) {
  const reduceMotion = useReducedMotion()

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(event) {
      if (event.key !== 'Escape') return
      event.preventDefault()
      onSkip()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onSkip])

  return (
    <div
      className={`parle-onboarding${open ? ' parle-onboarding--open' : ''}${docked ? ' parle-onboarding--docked' : ''}`}
      aria-hidden={!open}
      aria-modal={open ? 'false' : undefined}
    >
      {docked ? null : (
        <button
          type="button"
          className="parle-onboarding__backdrop"
          aria-label="Skip onboarding question"
          tabIndex={open ? 0 : -1}
          onClick={onSkip}
        />
      )}
      <motion.div
        className="parle-onboarding__sheet"
        role="dialog"
        aria-modal="false"
        aria-labelledby="parle-onboarding-title"
        initial={false}
        animate={open ? { opacity: 1, y: 0 } : { opacity: 0, y: 8 }}
        transition={reduceMotion ? { duration: 0 } : { duration: 0.22, ease: 'easeOut' }}
      >
        <p id="parle-onboarding-title" className="parle-onboarding__eyebrow">
          quick question so i can show up better for you
        </p>
        <div className="parle-onboarding__options">
          {ONBOARDING_OPTIONS.map((option) => (
            <button
              key={option.id}
              type="button"
              className="parle-onboarding__option"
              tabIndex={open ? 0 : -1}
              onClick={() => onSelect(option.id)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="parle-onboarding__skip"
          aria-label="Skip onboarding"
          tabIndex={open ? 0 : -1}
          onClick={onSkip}
        >
          Skip for now
        </button>
      </motion.div>
    </div>
  )
}

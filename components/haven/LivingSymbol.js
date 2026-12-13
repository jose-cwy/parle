import { useEffect, useRef } from 'react'
import { cn } from '../../lib/cn'

const RING_R = 13
const ARCH = { x1: 10.55, y1: 14.35, cx: 16, cy: 9.85, x2: 21.45, y2: 14.35 }

function prefersReducedMotion() {
  if (typeof window === 'undefined') return true
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function ringPath(amp, t, mode) {
  const n = 72
  const parts = []
  for (let i = 0; i <= n; i += 1) {
    const a = (i / n) * Math.PI * 2
    let w = 0
    if (mode === 'listening') {
      w = Math.sin(a * 3 + t * 2.1) * 0.42 + Math.sin(a * 5 - t * 1.35) * 0.22
    } else if (mode === 'talking') {
      w = Math.sin(a * 2 + t * 3.2) * 0.28 + Math.sin(a * 4 + t * 1.05) * 0.16
    }
    const rr = RING_R + w * amp
    const x = 16 + Math.cos(a) * rr
    const y = 16 + Math.sin(a) * rr
    parts.push(`${i === 0 ? 'M' : 'L'} ${x.toFixed(3)} ${y.toFixed(3)}`)
  }
  return `${parts.join(' ')} Z`
}

function archPath(amp, t, mode) {
  const samples = 18
  const pts = []
  for (let i = 0; i <= samples; i += 1) {
    const u = i / samples
    const mt = 1 - u
    const x = mt * mt * ARCH.x1 + 2 * mt * u * ARCH.cx + u * u * ARCH.x2
    const y = mt * mt * ARCH.y1 + 2 * mt * u * ARCH.cy + u * u * ARCH.y2
    const dx = 2 * mt * (ARCH.cx - ARCH.x1) + 2 * u * (ARCH.x2 - ARCH.cx)
    const dy = 2 * mt * (ARCH.cy - ARCH.y1) + 2 * u * (ARCH.y2 - ARCH.cy)
    const len = Math.hypot(dx, dy) || 1
    let w = 0
    if (mode === 'listening') w = Math.sin(u * Math.PI * 3 + t * 2.4) * 0.55
    else if (mode === 'talking') w = Math.sin(u * Math.PI * 2 + t * 3.1) * 0.38
    const nx = x + (-dy / len) * w * amp
    const ny = y + (dx / len) * w * amp
    pts.push(`${i === 0 ? 'M' : 'L'} ${nx.toFixed(3)} ${ny.toFixed(3)}`)
  }
  return pts.join(' ')
}

const IDLE_RING = ringPath(0, 0, 'idle')
const IDLE_ARCH = archPath(0, 0, 'idle')

export default function LivingSymbol({
  state = 'idle',
  amplitude = 0.36,
  size = 220,
  interactive = false,
  disabled = false,
  label,
  onActivate,
  className,
  testId,
}) {
  const ringRef = useRef(null)
  const archRef = useRef(null)
  const ampRef = useRef(amplitude)
  const stateRef = useRef(state)
  ampRef.current = amplitude
  stateRef.current = state

  const animated = state === 'listening' || state === 'talking'
  const thinking = state === 'thinking'
  const reduced = prefersReducedMotion()

  useEffect(() => {
    if (!animated || reduced) {
      if (ringRef.current) ringRef.current.setAttribute('d', IDLE_RING)
      if (archRef.current) archRef.current.setAttribute('d', IDLE_ARCH)
      return undefined
    }
    let raf = 0
    let t = 0
    let last = performance.now()
    const tick = (now) => {
      const dt = Math.min(0.05, (now - last) / 1000)
      last = now
      t += dt
      const mode = stateRef.current === 'talking' ? 'talking' : 'listening'
      const live = mode === 'listening'
      const target = live ? Math.max(0.12, Math.min(1.15, ampRef.current)) : 0.42
      const amp = reduced ? 0 : live ? target * 1.15 : 0.55
      if (ringRef.current) ringRef.current.setAttribute('d', ringPath(amp, t, mode))
      if (archRef.current) archRef.current.setAttribute('d', archPath(amp, t, mode))
      raf = requestAnimationFrame(tick)
    }
    raf = requestAnimationFrame(tick)
    return () => cancelAnimationFrame(raf)
  }, [animated, reduced])

  const svg = (
    <svg
      viewBox="0 0 32 32"
      width={size}
      height={size}
      className="parle-living-symbol__svg"
      aria-hidden={interactive ? true : undefined}
    >
      <path
        ref={ringRef}
        d={IDLE_RING}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinejoin="round"
      />
      <circle cx="16" cy="16" r="8.55" fill="var(--parle-canvas)" />
      <path
        ref={archRef}
        d={IDLE_ARCH}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  )

  const classes = cn(
    'parle-living-symbol',
    `parle-living-symbol--${state}`,
    thinking && !reduced && 'is-breathing',
    className,
  )

  if (!interactive) {
    return (
      <span className={classes} aria-hidden>
        {svg}
      </span>
    )
  }

  return (
    <button
      type="button"
      className={cn(classes, 'parle-living-symbol--interactive')}
      onClick={onActivate}
      disabled={disabled}
      aria-label={label}
      data-testid={testId}
    >
      {svg}
    </button>
  )
}

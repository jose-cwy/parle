import { useEffect, useRef } from 'react'

const LINE_COUNT = 27
const COLORS = ['#C4B2E9', '#B09BDC', '#A98BC5']

function prefersReducedMotion() {
  if (typeof window === 'undefined' || !window.matchMedia) return false
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches
}

function drawWave(ctx, width, height, time, amplitude, reduced) {
  ctx.clearRect(0, 0, width, height)
  const centreY = height / 2
  const scale = height / 168
  const speed = reduced ? 0 : 2.02
  const live = Math.max(0.12, Math.min(1.35, amplitude))
  const steps = Math.max(96, Math.floor(width / 3))

  for (let i = 0; i < LINE_COUNT; i += 1) {
    ctx.beginPath()
    ctx.strokeStyle = COLORS[i % COLORS.length]
    ctx.lineWidth = Math.max(0.85, 1.05 * scale)
    ctx.lineJoin = 'round'
    ctx.lineCap = 'round'

    for (let s = 0; s <= steps; s += 1) {
      const u = s / steps
      const envelope = Math.pow(Math.sin(Math.PI * u), 1.7)
      const y =
        centreY +
        envelope *
          (live * 65 * scale * Math.sin(u * 10.8 + time * speed + i * 0.105) +
            live * 23 * scale * Math.sin(u * 20.4 - time * speed * 0.65 - i * 0.14) +
            (i - 13) * 2.4 * scale)
      const x = u * width
      if (s === 0) ctx.moveTo(x, y)
      else ctx.lineTo(x, y)
    }

    ctx.globalAlpha = 0.42 + (i % 3) * 0.08
    ctx.stroke()
  }
  ctx.globalAlpha = 1
}

export default function FlowingWave({
  amplitude = 0.36,
  interactive = false,
  size = 'hero',
  disabled = false,
  label = 'Tap the wave to start talking',
  onActivate,
}) {
  const canvasRef = useRef(null)
  const wrapRef = useRef(null)
  const ampRef = useRef(amplitude)
  const displayedAmp = useRef(amplitude)
  const timeRef = useRef(0)
  const rafRef = useRef(0)

  ampRef.current = amplitude

  useEffect(() => {
    const canvas = canvasRef.current
    const wrap = wrapRef.current
    if (!canvas || !wrap) return undefined

    const ctx = canvas.getContext('2d', { alpha: true })
    if (!ctx) return undefined
    ctx.imageSmoothingEnabled = true

    const reduced = prefersReducedMotion()
    let last = performance.now()

    const resize = () => {
      const rect = wrap.getBoundingClientRect()
      const dpr = Math.min(window.devicePixelRatio || 1, 2)
      const width = Math.max(1, Math.floor(rect.width))
      const height = Math.max(1, Math.floor(rect.height))
      canvas.width = Math.floor(width * dpr)
      canvas.height = Math.floor(height * dpr)
      canvas.style.width = `${width}px`
      canvas.style.height = `${height}px`
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
      drawWave(ctx, width, height, timeRef.current, displayedAmp.current, reduced)
    }

    const tick = (now) => {
      const dt = Math.min(48, now - last) / 1000
      last = now
      timeRef.current += dt
      displayedAmp.current += (ampRef.current - displayedAmp.current) * 0.28
      const rect = wrap.getBoundingClientRect()
      drawWave(ctx, rect.width, rect.height, timeRef.current, displayedAmp.current, reduced)
      if (!reduced) rafRef.current = requestAnimationFrame(tick)
    }

    resize()
    const observer = new ResizeObserver(resize)
    observer.observe(wrap)
    if (reduced) {
      drawWave(ctx, wrap.clientWidth, wrap.clientHeight, 0, amplitude, true)
    } else {
      rafRef.current = requestAnimationFrame(tick)
    }

    return () => {
      observer.disconnect()
      if (rafRef.current) cancelAnimationFrame(rafRef.current)
    }
  }, [])

  const className = `parle-flow-wave parle-flow-wave--${size}`

  if (!interactive) {
    return (
      <div ref={wrapRef} className={className} aria-hidden>
        <canvas ref={canvasRef} />
      </div>
    )
  }

  return (
    <button
      type="button"
      ref={wrapRef}
      className={`${className} parle-flow-wave--interactive`}
      onClick={onActivate}
      disabled={disabled}
      aria-label={label}
      data-testid={size === 'hero' ? 'parle-voice-wave' : undefined}
    >
      <canvas ref={canvasRef} />
    </button>
  )
}

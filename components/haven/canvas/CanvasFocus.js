import { useEffect, useRef, useState } from 'react'
import { ChevronLeft, ChevronRight } from 'lucide-react'
import { shouldUseLongFocus } from '../../../lib/parle/canvasView'

export default function CanvasFocus({
  exchange,
  index,
  total,
  onPrev,
  onNext,
  onJumpLatest,
  renderUser,
  renderAssistant,
  streaming,
}) {
  const computedLong = shouldUseLongFocus(exchange, streaming ? exchange?.assistant?.text : '')
  const [longLayout, setLongLayout] = useState(computedLong)
  const latestRef = useRef(null)
  const isLatest = total > 0 && index === total - 1

  useEffect(() => {
    setLongLayout(shouldUseLongFocus(exchange, streaming ? exchange?.assistant?.text : ''))
  }, [index, exchange?.user?.id, exchange?.assistant?.id])

  useEffect(() => {
    if (computedLong) setLongLayout(true)
  }, [computedLong])

  useEffect(() => {
    if (!streaming || !isLatest) return
    latestRef.current?.scrollIntoView({ block: 'end', behavior: 'smooth' })
  }, [streaming, isLatest, exchange?.assistant?.text])

  if (!exchange) {
    return <p className="parle-moments__lead">This conversation does not have an exchange to focus yet.</p>
  }

  return (
    <div className={longLayout ? 'parle-canvas-focus is-long' : 'parle-canvas-focus is-short'}>
      <div className="parle-canvas-focus__nav">
        <button
          type="button"
          className="parle-canvas-iconbtn"
          onClick={onPrev}
          disabled={index <= 0}
          aria-label="Previous exchange"
        >
          <ChevronLeft size={18} />
        </button>
        <div className="parle-canvas-focus__nav-copy">
          <span>
            Exchange {index + 1} of {total}
          </span>
          {isLatest ? (
            <span className="parle-canvas-focus__latest">
              {streaming ? 'Latest reply, still arriving' : 'Latest'}
            </span>
          ) : (
            <button type="button" className="parle-canvas-focus__jump" onClick={onJumpLatest}>
              Jump to latest
            </button>
          )}
        </div>
        <button
          type="button"
          className="parle-canvas-iconbtn"
          onClick={onNext}
          disabled={index >= total - 1}
          aria-label="Next exchange"
        >
          <ChevronRight size={18} />
        </button>
      </div>
      {renderUser?.(exchange, longLayout ? 'focus-long' : 'focus-short')}
      <div ref={latestRef}>
        {renderAssistant?.(exchange, longLayout ? 'focus-long' : 'focus-short')}
      </div>
    </div>
  )
}

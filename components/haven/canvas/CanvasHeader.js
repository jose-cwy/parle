import { Bookmark, ListTree, MoreHorizontal, PanelLeftOpen } from 'lucide-react'
import { cn } from '../../../lib/cn'

export default function CanvasHeader({
  title,
  view,
  onViewChange,
  onOpenSidebar,
  onOpenExplore,
  onOpenOptions,
  showSidebarToggle,
}) {
  return (
    <header className="parle-canvas-header">
      {showSidebarToggle ? (
        <button type="button" className="parle-canvas-iconbtn parle-canvas-header__sidebar" onClick={onOpenSidebar} aria-label="Open sidebar">
          <PanelLeftOpen size={18} strokeWidth={1.8} />
        </button>
      ) : null}
      <h1 className="parle-canvas-header__title">{title || 'New conversation'}</h1>
      <div className="parle-canvas-toggle" role="group" aria-label="Conversation view">
        <button type="button" aria-pressed={view === 'chat'} onClick={() => onViewChange('chat')}>
          Chat
        </button>
        <button type="button" aria-pressed={view === 'focus'} onClick={() => onViewChange('focus')}>
          Focus
        </button>
      </div>
      <button type="button" className="parle-canvas-iconbtn parle-canvas-header__explore" onClick={onOpenExplore} aria-label="Explore conversation">
        <ListTree size={18} strokeWidth={1.8} />
      </button>
      <button
        type="button"
        className={cn('parle-canvas-iconbtn', 'parle-canvas-header__options')}
        onClick={onOpenOptions}
        aria-label="Conversation options"
      >
        <MoreHorizontal size={18} strokeWidth={1.8} />
      </button>
      <span className="sr-only">
        <Bookmark size={1} />
      </span>
    </header>
  )
}

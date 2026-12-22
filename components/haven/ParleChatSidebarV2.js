import { useRouter } from 'next/router'
import { useEffect, useRef, useState } from 'react'
import {
  ChevronLeft,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  Pencil,
  Settings,
  SquarePen,
  Bookmark,
  Archive,
  History,
  RotateCcw,
  Trash2,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  getChatReturnPath,
  navigateAwayFromChat,
  prefetchChatExitRoutes,
  rememberChatReturnFromReferrer,
} from '../../lib/parle/chatNavigation'
import ParleLogo from '../brand/ParleLogo'
import PrivacySpaceNote from './canvas/PrivacySpaceNote'
import { groupSessionsByTime } from '../../lib/parle/canvasView'
import { accountLabel } from '../../lib/parle/displayName'

function userDisplayName(user) {
  return accountLabel(user)
}

function userInitial(user) {
  const name = userDisplayName(user)
  return name.charAt(0).toUpperCase()
}

export default function ParleChatSidebar({
  isAuthed,
  authResolved = true,
  sessionEnded = false,
  user,
  sessions,
  activeSessionId,
  mobileOpen,
  onCloseMobile,
  onToggleCollapse,
  onNewChat,
  onSelectSession,
  onDeleteSession,
  onArchiveSession,
  onRestoreSession,
  archivedSessions = [],
  legacyHistory = null,
  onSelectLegacyHistory,
  onRenameSession,
  onOpenSettings,
}) {
  const router = useRouter()
  const [renamingId, setRenamingId] = useState(null)
  const [renameDraft, setRenameDraft] = useState('')
  const renameInputRef = useRef(null)

  useEffect(() => {
    if (renamingId && renameInputRef.current) {
      renameInputRef.current.focus()
      renameInputRef.current.select()
    }
  }, [renamingId])

  useEffect(() => {
    rememberChatReturnFromReferrer()
    prefetchChatExitRoutes(router)
  }, [router.pathname])

  function navigateFromSidebar(path) {
    navigateAwayFromChat(router, path, { onNavigate: onCloseMobile })
  }

  function handleBack() {
    navigateFromSidebar(getChatReturnPath('/'))
  }

  function handleLogoClick() {
    navigateFromSidebar('/')
  }

  function prefetchSidebarDestination(path) {
    const target = path || getChatReturnPath('/')
    void router.prefetch(target)
  }

  function handleLoginClick() {
    navigateFromSidebar('/login')
  }

  function handleSignupClick() {
    navigateFromSidebar('/register')
  }

  function startRename(session, e) {
    e.preventDefault()
    e.stopPropagation()
    setRenamingId(session.id)
    setRenameDraft(session.title)
  }

  function cancelRename() {
    setRenamingId(null)
    setRenameDraft('')
  }

  function commitRename(session) {
    const trimmed = renameDraft.trim()
    if (trimmed && trimmed !== session.title) {
      onRenameSession?.(session, trimmed)
    }
    cancelRename()
  }

  return (
    <>
      {mobileOpen && (
        <button
          type="button"
          className="parle-chat-sidebar__backdrop parle-mobile-only"
          aria-label="Close sidebar"
          onClick={onCloseMobile}
        />
      )}

      <aside
        className={cn(
          'parle-chat-sidebar',
          mobileOpen && 'parle-chat-sidebar--open',
        )}
        aria-label="Chat sidebar"
      >
        <div className="parle-chat-sidebar__header">
          <div className="parle-chat-sidebar__brand-row">
            <button
              type="button"
              onClick={handleBack}
              onMouseEnter={() => prefetchSidebarDestination(getChatReturnPath('/'))}
              onFocus={() => prefetchSidebarDestination(getChatReturnPath('/'))}
              className="parle-chat-sidebar__back-btn"
              aria-label="Go back"
              title="Go back"
            >
              <ChevronLeft size={18} strokeWidth={2} aria-hidden />
            </button>
            <button
              type="button"
              onClick={handleLogoClick}
              onMouseEnter={() => prefetchSidebarDestination('/')}
              onFocus={() => prefetchSidebarDestination('/')}
              className="parle-chat-sidebar__brand-logo"
              aria-label="parlé home"
            >
              <ParleLogo variant="inline" size="md" />
            </button>
            <div className="parle-chat-sidebar__brand-actions">
              <button
                type="button"
                className="parle-chat-sidebar__collapse-btn"
                aria-label={mobileOpen ? 'Close sidebar' : 'Collapse sidebar'}
                title={mobileOpen ? 'Close sidebar' : 'Collapse sidebar'}
                onClick={() => {
                  if (mobileOpen) onCloseMobile?.()
                  else onToggleCollapse()
                }}
              >
                <PanelLeftClose size={17} strokeWidth={1.75} />
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => {
              onNewChat()
              onCloseMobile?.()
            }}
            className="parle-chat-sidebar__new-chat mt-4 w-full flex items-center gap-2 px-3 py-2.5 rounded-xl border border-border/80 text-[11px] text-foreground/90 hover:bg-black/[0.03] transition"
          >
            <SquarePen size={15} strokeWidth={1.75} className="shrink-0 opacity-70" />
            <span>New chat</span>
          </button>
          <button
            type="button"
            className={cn(
              'parle-canvas-nav mt-2 w-full flex items-center gap-2 px-3 py-2.5',
              router.pathname === '/moments' && 'parle-canvas-nav--active',
            )}
            aria-current={router.pathname === '/moments' ? 'page' : undefined}
            onClick={() => navigateFromSidebar('/moments')}
          >
            <Bookmark size={15} strokeWidth={1.75} className="parle-canvas-nav__mark shrink-0" />
            <span>Moments</span>
          </button>
          <div className="parle-chat-sidebar__nav-rule" aria-hidden="true" />
        </div>

        <div className="parle-chat-sidebar__scroll">
        <div className="parle-chat-sidebar__history">
          {sessions.length > 0 ? (
              groupSessionsByTime(sessions).map((group) => (
              <div key={group.id}>
                <p className="parle-chat-sidebar__group-label">{group.label}</p>
              <ul className="flex flex-col gap-0.5">
                {group.items.map((session) => {
                  const active = session.id === activeSessionId
                  const disabled = session.loadable === false
                  const showDelete = session.deletable && !disabled
                  const showRename = session.renamable && !disabled
                  const showArchive = session.archivable && !disabled
                  const showArchiveUnavailable = session.archiveUnavailable && !disabled
                  const showActions = showRename || showDelete || showArchive || showArchiveUnavailable
                  const isRenaming = renamingId === session.id

                  return (
                    <li key={session.id} className="group relative overflow-hidden">
                      {isRenaming ? (
                        <div className="px-2 py-1.5">
                          <input
                            ref={renameInputRef}
                            type="text"
                            value={renameDraft}
                            maxLength={80}
                            onChange={(e) => setRenameDraft(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault()
                                commitRename(session)
                              }
                              if (e.key === 'Escape') {
                                e.preventDefault()
                                cancelRename()
                              }
                            }}
                            onBlur={() => commitRename(session)}
                            className="parle-chat-sidebar__rename-input"
                            aria-label="Chat name"
                          />
                        </div>
                      ) : (
                        <>
                          <button
                            type="button"
                            disabled={disabled}
                            onClick={() => {
                              if (!disabled) {
                                onSelectSession(session)
                                onCloseMobile?.()
                              }
                            }}
                            className={cn(
                              'parle-chat-sidebar__session-btn w-full text-left px-3 py-2.5 rounded-lg text-[11px] leading-snug transition',
                              showActions ? 'pr-[4.25rem]' : '',
                              active && 'parle-chat-sidebar__session-btn--active',
                              disabled && 'parle-chat-sidebar__session-btn--disabled',
                            )}
                            title={session.title}
                          >
                            <span className="block truncate">{session.title}</span>
                          </button>
                          {showActions && (
                            <div
                              className={cn(
                                'parle-chat-sidebar__session-actions',
                                active && 'parle-chat-sidebar__session-actions--visible',
                              )}
                            >
                              {showRename && (
                                <button
                                  type="button"
                                  onClick={(e) => startRename(session, e)}
                                  className="parle-chat-sidebar__session-action"
                                  aria-label={`Rename ${session.title}`}
                                  title="Rename chat"
                                >
                                  <Pencil size={14} strokeWidth={1.75} />
                                </button>
                              )}
                              {showArchive && (
                                <button
                                  type="button"
                                  onClick={(e) => onArchiveSession(session, e)}
                                  className="parle-chat-sidebar__session-action"
                                  data-conversation-id={session.id}
                                  aria-label={`Archive ${session.title}`}
                                  title="Archive"
                                >
                                  <Archive size={14} strokeWidth={1.75} />
                                </button>
                              )}
                              {showDelete && (
                                <button
                                  type="button"
                                  onClick={(e) => onDeleteSession(session, e)}
                                  className="parle-chat-sidebar__session-action parle-chat-sidebar__session-action--delete"
                                  aria-label={`Delete ${session.title}`}
                                  title="Delete chat"
                                >
                                  <Trash2 size={14} strokeWidth={1.75} />
                                </button>
                              )}
                              {showArchiveUnavailable && (
                                <button
                                  type="button"
                                  disabled
                                  className="parle-chat-sidebar__session-action parle-chat-sidebar__session-action--delete"
                                  aria-label="Archive is not available in this rehearsal build"
                                  title="Archive is not available in this rehearsal build"
                                >
                                  <Trash2 size={14} strokeWidth={1.75} />
                                </button>
                              )}
                            </div>
                          )}
                        </>
                      )}
                    </li>
                  )
                })}
              </ul>
              </div>
              ))
            ) : null}
        </div>
          {isAuthed && archivedSessions.length > 0 && (
            <div className="parle-chat-sidebar__archived">
              <p className="text-[10px] uppercase tracking-[0.16em] text-muted-foreground mb-2 px-1">Archived</p>
              <ul className="flex flex-col gap-0.5">
                {archivedSessions.map((session) => (
                  <li key={session.id} className="group relative">
                    <div className="parle-chat-sidebar__archived-row">
                      <span className="parle-chat-sidebar__archived-title" title={session.title}>
                        {session.title}
                      </span>
                      <button
                        type="button"
                        onClick={(e) => onRestoreSession?.(session, e)}
                        className="parle-chat-sidebar__session-action parle-chat-sidebar__restore"
                        data-conversation-id={session.id}
                        aria-label={`Restore ${session.title}`}
                        title="Restore"
                      >
                        <RotateCcw size={14} strokeWidth={1.75} />
                      </button>
                    </div>
                  </li>
                ))}
              </ul>
              <p className="mt-2 text-[10px] text-muted-foreground leading-relaxed px-1">
                Archived chats stay stored and can be restored. They are not permanently deleted.
              </p>
            </div>
          )}
          {isAuthed && legacyHistory?.conversation && (
            <div className="parle-chat-sidebar__legacy">
              <p className="parle-chat-sidebar__legacy-kicker">Earlier conversations</p>
              <button
                type="button"
                className="parle-chat-sidebar__legacy-open"
                onClick={() => {
                  onSelectLegacyHistory?.(legacyHistory)
                  onCloseMobile?.()
                }}
                aria-current={activeSessionId === legacyHistory.conversation.id ? 'true' : undefined}
              >
                <History size={14} strokeWidth={1.75} aria-hidden />
                <span className="min-w-0 flex-1 truncate">Earlier conversations</span>
              </button>
              <p className="parle-chat-sidebar__legacy-note">
                {legacyHistory.migration?.incomplete
                  ? 'Saved history is still incomplete. Some older messages may be missing.'
                  : legacyHistory.migration?.pendingQuiesce
                    ? 'History is available and may still receive additional saved messages.'
                    : legacyHistory.migration?.complete
                      ? 'Previous account history, kept in the order it was saved. Not one original chat.'
                      : 'Previous account history, kept in the order it was saved.'}
              </p>
            </div>
          )}
        </div>

        <div className="parle-chat-sidebar__footer">
          {authResolved && !isAuthed && !sessionEnded ? (
            <div className="parle-chat-sidebar__guest-bar">
              <span className="parle-chat-sidebar__guest-mode">Guest mode</span>
              <PrivacySpaceNote iconOnly />
            </div>
          ) : null}

          {isAuthed && user ? (
            <div className="parle-chat-sidebar__account">
              <span className="parle-chat-sidebar__avatar" aria-hidden="true">
                {userInitial(user)}
              </span>
              <span className="parle-chat-sidebar__account-name">
                {userDisplayName(user)}
              </span>
              <button
                type="button"
                onClick={() => {
                  onOpenSettings?.()
                  onCloseMobile?.()
                }}
                className="parle-chat-sidebar__settings-btn"
                aria-label="Settings"
                title="Settings"
              >
                <Settings size={15} strokeWidth={1.75} />
              </button>
            </div>
          ) : authResolved ? (
            <div className="parle-chat-sidebar__auth-links">
              <button
                type="button"
                onClick={handleLoginClick}
                className="parle-chat-sidebar__auth-pill parle-chat-sidebar__auth-pill--login"
              >
                Log in
              </button>
              <button
                type="button"
                onClick={handleSignupClick}
                className="parle-chat-sidebar__auth-pill parle-chat-sidebar__auth-pill--signup"
              >
                Sign up
              </button>
            </div>
          ) : null}
        </div>
      </aside>
    </>
  )
}

export function ParleChatMobileMenuButton({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="parle-chat-sidebar-toggle parle-chat-sidebar-toggle--mobile parle-mobile-only"
      aria-label="Open chat menu"
    >
      <Menu size={20} strokeWidth={1.75} />
    </button>
  )
}

export function ParleChatMobileToolbar({ onOpenHistory }) {
  return (
    <div className="parle-chat-mobile-toolbar parle-mobile-only">
      <button
        type="button"
        onClick={onOpenHistory}
        className="parle-chat-mobile-toolbar__btn parle-chat-sidebar-toggle parle-chat-sidebar-toggle--open"
        aria-label="Open sidebar"
      >
        <PanelLeftOpen size={20} strokeWidth={1.75} aria-hidden />
      </button>
    </div>
  )
}

export function ParleChatSidebarExpandButton({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="parle-chat-sidebar-toggle parle-chat-sidebar-toggle--desktop parle-desktop-only"
      aria-label="Expand sidebar"
      title="Expand sidebar"
    >
      <PanelLeftOpen size={20} strokeWidth={1.75} />
    </button>
  )
}

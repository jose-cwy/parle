import { useCallback, useEffect, useState } from 'react'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { motion } from 'framer-motion'
import { Bookmark, Copy, MessageCircle, Trash2 } from 'lucide-react'
import { fetchAuthUser } from '../../../lib/authSession'
import { cn } from '../../../lib/cn'
import {
  formatMomentWhen,
  listMoments,
  momentDayKey,
  momentDayLabel,
  momentHasLiveConversation,
  MOMENT_PREVIEW_CHARS,
  removeMoment,
} from '../../../lib/parle/momentsStore'
import {
  archiveConversation as archiveConversationRequest,
  listConversations,
  loadConversationTitles,
  restoreConversation as restoreConversationRequest,
} from '../../../lib/parle/conversationClient'
import { setStoredTheme, THEMES } from '../../../lib/theme'
import ParleChatSidebar, {
  ParleChatMobileToolbar,
  ParleChatSidebarExpandButton,
} from '../ParleChatSidebarV2'
import { ParleSettingsPopup } from '../ParleSettings'
import DeleteConversationDialog from './DeleteConversationDialog'

const SIDEBAR_COLLAPSED_KEY = 'parle-chat-sidebar-collapsed'

function groupMoments(moments) {
  const groups = []
  const index = new Map()
  for (const row of moments || []) {
    const key = momentDayKey(row.createdAt)
    if (!index.has(key)) {
      const group = { key, label: momentDayLabel(row.createdAt), rows: [] }
      index.set(key, group)
      groups.push(group)
    }
    index.get(key).rows.push(row)
  }
  return groups
}

function mapSessions(conversations, titles) {
  return (conversations || []).map((row) => ({
    id: row.id,
    title: titles?.[row.id] || row.title || 'New Chat',
    loadable: true,
    deletable: false,
    archivable: true,
    renamable: false,
  }))
}

export default function ParleMomentsCanvas() {
  const router = useRouter()
  const [user, setUser] = useState(null)
  const [isAuthed, setIsAuthed] = useState(false)
  const [moments, setMoments] = useState([])
  const [ready, setReady] = useState(false)
  const [copiedId, setCopiedId] = useState('')
  const [sessions, setSessions] = useState([])
  const [archivedSessions, setArchivedSessions] = useState([])
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [pendingRemoveId, setPendingRemoveId] = useState('')
  const [expandedIds, setExpandedIds] = useState({})
  const [status, setStatus] = useState('')

  useEffect(() => {
    setStoredTheme(THEMES.DARK)
  }, [])

  useEffect(() => {
    try {
      if (localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true') setSidebarCollapsed(true)
    } catch {
      /* ignore */
    }
  }, [])

  const toggleSidebarCollapsed = useCallback(() => {
    setSidebarCollapsed((prev) => {
      const next = !prev
      try {
        localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
      } catch {
        /* ignore */
      }
      return next
    })
  }, [])

  const expandSidebar = useCallback(() => {
    setSidebarCollapsed(false)
    try {
      localStorage.setItem(SIDEBAR_COLLAPSED_KEY, 'false')
    } catch {
      /* ignore */
    }
  }, [])

  async function refreshConversations(authUser) {
    if (!authUser) {
      setSessions([])
      setArchivedSessions([])
      return
    }
    const titles = loadConversationTitles(authUser.id)
    const [listed, archivedListed] = await Promise.all([
      listConversations().catch(() => ({ conversations: [] })),
      listConversations({ status: 'archived' }).catch(() => ({ conversations: [] })),
    ])
    const conversations = listed.unauthorized ? [] : listed.conversations || []
    const archived = (archivedListed.unauthorized ? [] : archivedListed.conversations || [])
      .filter((row) => row.origin !== 'legacy_timeline')
    setSessions(mapSessions(conversations, titles))
    setArchivedSessions(archived.map((row) => ({
      id: row.id,
      title: titles?.[row.id] || row.title || 'New Chat',
    })))
  }

  useEffect(() => {
    let active = true
    fetchAuthUser()
      .then(async (authUser) => {
        if (!active) return
        setUser(authUser)
        setIsAuthed(Boolean(authUser))
        const rows = await listMoments({ isAuthed: Boolean(authUser) })
        if (active) setMoments(rows)
        await refreshConversations(authUser)
      })
      .finally(() => {
        if (active) setReady(true)
      })
    return () => {
      active = false
    }
  }, [])

  function goToChat(conversationId) {
    if (conversationId) router.push(`/chat?c=${encodeURIComponent(conversationId)}`)
    else router.push('/chat')
  }

  async function onRemove(id) {
    const ok = await removeMoment({ isAuthed, id })
    if (!ok) {
      setStatus('Could not remove this Moment. Try again.')
      return
    }
    setMoments((prev) => prev.filter((row) => row.id !== id))
    setPendingRemoveId('')
  }

  async function onCopy(moment) {
    try {
      await navigator.clipboard.writeText(moment.text)
      setCopiedId(moment.id)
      window.setTimeout(() => setCopiedId((current) => (current === moment.id ? '' : current)), 1600)
    } catch {
      setStatus('Could not copy this Moment.')
    }
  }

  async function confirmDeleteConversation(keepMoments) {
    const session = pendingDelete
    if (!session?.id) return { ok: false, error: 'Nothing to delete.' }
    try {
      const res = await fetch(`/api/conversations/${session.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: 'deleted', keepMoments }),
      })
      if (!res?.ok) return { ok: false, error: 'Could not delete this conversation. Try again.' }
      await refreshConversations(user)
      setPendingDelete(null)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not delete this conversation. Try again.' }
    }
  }

  return (
    <div
      className={cn(
        'parle-chat-layout',
        'parle-chat-layout--voice',
        'parle-chat-layout--canvas',
        sidebarCollapsed && 'parle-chat-layout--sidebar-collapsed',
      )}
    >
      <ParleChatSidebar
        isAuthed={isAuthed}
        authResolved={ready}
        user={user}
        sessions={sessions}
        activeSessionId={null}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleCollapse={toggleSidebarCollapsed}
        onNewChat={() => goToChat()}
        onSelectSession={(session) => goToChat(session.id)}
        onDeleteSession={(session, event) => {
          event?.preventDefault?.()
          event?.stopPropagation?.()
          setPendingDelete(session)
        }}
        onArchiveSession={async (session, event) => {
          event?.preventDefault?.()
          event?.stopPropagation?.()
          if (!session?.id) return
          await archiveConversationRequest(session.id).catch(() => null)
          await refreshConversations(user)
        }}
        onRestoreSession={async (session) => {
          if (!session?.id) return
          await restoreConversationRequest(session.id).catch(() => null)
          await refreshConversations(user)
        }}
        archivedSessions={archivedSessions}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <ParleSettingsPopup
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        isAuthed={isAuthed}
      />

      <div className="parle-chat-main">
        <ParleChatMobileToolbar onOpenHistory={() => setMobileSidebarOpen(true)} />
        {sidebarCollapsed ? (
          <ParleChatSidebarExpandButton onClick={expandSidebar} />
        ) : null}
        <div className="parle-chat-main__scroll">
          <div className="parle-chat-main__scroll-inner">
            <main className="parle-moments parle-moments--canvas">
              <header className="parle-moments-page__header">
                <h1>Moments</h1>
                <p>
                  <Link href="/chat" className="parle-moments-page__empty-link">
                    Return to chat
                  </Link>
                </p>
                <p className="parle-moments-page__sub">
                  A private collection of lines that helped — reassurance, a boundary, a realisation.
                </p>
                {ready && !isAuthed ? (
                  <p className="parle-moments-page__privacy">
                    Guest Moments stay in this browser without application-level encryption. They are not synced unless you later import them.
                  </p>
                ) : null}
              </header>
              {!ready ? <p className="parle-moments-page__status">Loading…</p> : null}
              {ready && !moments.length ? (
                <div className="parle-moments-page__empty">
                  <Bookmark size={22} strokeWidth={1.6} aria-hidden />
                  <p>Nothing kept yet.</p>
                  <span>When a reply lands, tap the bookmark to keep it here. Nothing is saved automatically.</span>
                  <Link href="/chat" className="parle-moments-page__empty-link">
                    Return to chat
                  </Link>
                </div>
              ) : null}
              {status ? (
                <p className="parle-moments-page__status" role="status">
                  {status}
                </p>
              ) : null}
              <div className="parle-moments-page__list">
                {groupMoments(moments).map((group) => (
                  <section key={group.key} className="parle-moments-page__day" aria-label={group.label}>
                    <h2 className="parle-moments-page__day-label">{group.label}</h2>
                    {group.rows.map((moment) => {
                      const knownIds = isAuthed
                        ? new Set([
                          ...sessions.map((row) => row.id),
                          ...archivedSessions.map((row) => row.id),
                        ])
                        : null
                      const canReturn = momentHasLiveConversation(moment, knownIds)
                      const long = String(moment.text || '').length > MOMENT_PREVIEW_CHARS
                      const expanded = Boolean(expandedIds[moment.id])
                      const display = long && !expanded
                        ? `${String(moment.text).slice(0, MOMENT_PREVIEW_CHARS).trim()}…`
                        : moment.text
                      const chatHref = moment.conversationId
                        ? `/chat?c=${encodeURIComponent(moment.conversationId)}`
                        : '/chat'
                      return (
                  <motion.article
                    key={moment.id}
                    className={cn('parle-moment-card', long && 'parle-moment-card--long')}
                    initial={{ opacity: 0, y: 8 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
                  >
                    <blockquote>{display}</blockquote>
                    <p className="parle-moment-card__meta">
                      <time dateTime={moment.createdAt}>
                        {formatMomentWhen(moment.createdAt)}
                      </time>
                      {moment.source === 'excerpt' ? <span>A passage you chose</span> : null}
                      {!canReturn ? <span>Kept without the original conversation</span> : null}
                    </p>
                    {long ? (
                      <button
                        type="button"
                        className="parle-moment-card__expand"
                        onClick={() => setExpandedIds((prev) => ({ ...prev, [moment.id]: !expanded }))}
                        aria-expanded={expanded}
                      >
                        {expanded ? 'Show less' : 'Read all'}
                      </button>
                    ) : null}
                    <div className="parle-moment-card__actions">
                      {canReturn ? (
                        <Link
                          href={chatHref}
                          className="parle-moment-card__action"
                          title="Return to conversation"
                          aria-label="Return to conversation"
                        >
                          <MessageCircle size={15} strokeWidth={1.75} aria-hidden />
                          <span>Return to conversation</span>
                        </Link>
                      ) : null}
                      <button
                        type="button"
                        className="parle-moment-card__action"
                        onClick={() => onCopy(moment)}
                        title={copiedId === moment.id ? 'Copied' : 'Copy'}
                        aria-label={copiedId === moment.id ? 'Copied' : 'Copy'}
                      >
                        <Copy size={15} strokeWidth={1.75} aria-hidden />
                        <span>{copiedId === moment.id ? 'Copied' : 'Copy'}</span>
                      </button>
                      {pendingRemoveId === moment.id ? (
                        <span className="parle-moment-card__confirm">
                          <span>Remove this Moment?</span>
                          <button
                            type="button"
                            className="parle-moment-card__action parle-moment-card__action--danger"
                            onClick={() => onRemove(moment.id)}
                          >
                            Remove
                          </button>
                          <button
                            type="button"
                            className="parle-moment-card__action"
                            onClick={() => setPendingRemoveId('')}
                          >
                            Keep
                          </button>
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="parle-moment-card__action parle-moment-card__action--danger"
                          onClick={() => setPendingRemoveId(moment.id)}
                          title="Remove Moment"
                          aria-label="Remove Moment"
                        >
                          <Trash2 size={15} strokeWidth={1.75} aria-hidden />
                          <span>Remove</span>
                        </button>
                      )}
                    </div>
                  </motion.article>
                      )
                    })}
                  </section>
                ))}
              </div>
            </main>
          </div>
        </div>
      </div>

      <DeleteConversationDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.title}
        guest={!isAuthed}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteConversation}
      />
    </div>
  )
}

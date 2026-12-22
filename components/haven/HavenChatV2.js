import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { motion } from 'framer-motion'
import Link from 'next/link'
import { useRouter } from 'next/router'
import { Check, ChevronLeft, ChevronRight, Clock, CloudRain, Copy, Heart, MessageCircle, Mic, MoreHorizontal, Pencil, RotateCcw, X } from 'lucide-react'
import { fetchAuthUser, hadAuthSession } from '../../lib/authSession'
import { containsCrisisLanguage } from '../../lib/chatSafety'
import { cn } from '../../lib/cn'
import { pulseWarmth } from '../../lib/warmthPulse'
import { useTopProgress } from '../../lib/hooks/useTopProgress'
import { track } from '../../lib/events'
import { voiceConversationKey } from '../../lib/parle/voiceSession'
import ChatInputBar, { ChatSessionProviders, ModeSelect } from './ChatInputBar'
import { VoiceEmptyHeading, VoiceHomeStage, VoiceLayoutShell } from './VoiceListenSession'
import ReplyGeneratingDots from './canvas/ReplyGeneratingDots'
import ParleLogo from '../brand/ParleLogo'
import CanvasHeader from './canvas/CanvasHeader'
import CanvasFocus from './canvas/CanvasFocus'
import CanvasExplore from './canvas/CanvasExplore'
import CanvasAssistantActions from './canvas/CanvasAssistantActions'
import DeleteConversationDialog from './canvas/DeleteConversationDialog'
import {
  loadViewPreference,
  saveViewPreference,
  pairExchanges,
  isLongText,
  modeInteractionActions,
} from '../../lib/parle/canvasView'
import {
  applyGuestConversationDelete,
  countGuestMomentsForConversation,
  loadGuestMoments,
  remapGuestMomentConversationIds,
} from '../../lib/parle/momentsStore'
import {
  buildImportPayload,
  eligibleGuestConversations,
  markPrompt,
  promptRecord,
  shouldAutoOfferImport,
} from '../../lib/parle/guestImportClient'
import GuestImportConsentDialog from './canvas/GuestImportConsentDialog'
import {
  getDefaultGuestLocalStore,
  guestStorageErrorMessage,
} from '../../lib/parle/guestLocalStore'
import GuestConsentBanner from './GuestConsentBanner'
import PrivacySpaceNote from './canvas/PrivacySpaceNote'
import { setStoredTheme, THEMES } from '../../lib/theme'
import MessageFeedbackActions from './MessageFeedbackActions'
import ProductPulseCard, {
  markOutcomeSurveyShownToday,
  wasOutcomeSurveyShownToday,
} from './ProductPulseCard'
import surveyEnding from '../../lib/parle/surveyEnding'
import {
  getChatReturnPath,
  navigateAwayFromChat,
} from '../../lib/parle/chatNavigation'
import { greetingDisplayName } from '../../lib/parle/displayName'
import ParleChatSidebar, {
  ParleChatMobileToolbar,
  ParleChatSidebarExpandButton,
} from './ParleChatSidebarV2'
import { ParleSettingsPopup } from './ParleSettings'
import {
  DEFAULT_MODE,
  MODE_SWITCH_ACK,
  STOP_CONTACT_OPENING,
  getModeLabel,
  getSelectableModeById,
  resolveSelectableModeId,
} from '../../lib/parle/modes'
import {
  getChatArchives,
  getChatArchiveById,
  saveChatArchive,
  removeChatArchive,
  renameChatArchive,
  uniquifyArchiveTitle,
  migrateLegacyArchiveTitles,
  pruneArchivesMatchingMessages,
  isArchiveDeleted,
} from '../../lib/parle/chatArchives'
import { shouldIgnoreCommit } from '../../lib/parle/sessionCommit'
import {
  listConversations,
  listLegacyHistory,
  createConversation,
  getConversation,
  postConversationMessage,
  archiveConversation as archiveConversationRequest,
  restoreConversation as restoreConversationRequest,
  mergeLegacyPages,
  persistConversationUrl,
  readConversationIdFromUrl,
  loadStoredConversationId,
  resolveConversationSelection,
  shouldApplyBootstrappedConversation,
  resolveActiveConversationRef,
  saveSelectedConversationId,
  loadConversationTitles,
  saveConversationTitle,
  mapConversationMessages,
  sidebarConversationTitle,
  isPersistedConversationRow,
  shouldShowUnavailableConversation,
} from '../../lib/parle/conversationClient'
import {
  clearLiveSessionMeta,
  getPreferredModeId,
  loadLiveSessionMeta,
  saveLiveSessionMeta,
  setChatLocalUserId,
  setPreferredModeId,
} from '../../lib/parle/chatPreferences'
import OnboardingSheet from './OnboardingSheet'
import {
  getGuestOnboardingReason,
  isGuestOnboardingAnswered,
  saveGuestOnboarding,
} from '../../lib/parle/onboarding'
import { getGuestSessionToken, setGuestSessionToken, clearGuestSessionToken } from '../../lib/parle/guestSessionToken'
import {
  clearGuestChatDraft,
} from '../../lib/parle/guestChatDraft'
import { parseBoldSegments } from '../../lib/parle/renderBoldText'
import {
  createAnimationFrameBatcher,
  createThrottledRunner,
  isNearBottom,
  patchStreamingAssistantMessage,
} from '../../lib/parle/chatUiPerf'

const CURRENT_SESSION_ID = 'current-live'
const CONVERSATION_UUID_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function resolvedConversationId(id) {
  const value = String(id || '').trim()
  if (!CONVERSATION_UUID_RE.test(value)) return null
  return value
}
const SIDEBAR_COLLAPSED_KEY = 'parle-chat-sidebar-collapsed'
const LIVE_SESSION_TITLE = 'New Chat'
const guestLocalStore = typeof window === 'undefined' ? null : getDefaultGuestLocalStore()
if (typeof window !== 'undefined' && guestLocalStore && process.env.NODE_ENV !== 'production') {
  window.__parleGuestLocalStore = guestLocalStore
}

const EMPTY_STATE_QUICK_PROMPTS = [
  { text: 'I miss them', icon: Heart },
  { text: "I can't move on", icon: MessageCircle },
  { text: 'It really hurts right now', icon: CloudRain },
]

const MODE_ACK_TEXTS = new Set(
  Object.values(MODE_SWITCH_ACK).filter((value) => typeof value === 'string' && value),
)

function createMessageId() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) {
    return crypto.randomUUID()
  }
  return `${Date.now()}-${Math.random().toString(36).slice(2, 9)}`
}

function cloneMessage(message) {
  return { ...message }
}

function isEphemeralAssistant(message) {
  if (!message || message.role !== 'assistant') return false
  if (message.ephemeral) return true
  if (message.text === STOP_CONTACT_OPENING) return true
  return MODE_ACK_TEXTS.has(message.text)
}

function mapServerHistory(rows) {
  return (rows || []).map((m) => ({
    id: m.id != null ? String(m.id) : createMessageId(),
    role: m.role === 'user' ? 'user' : 'assistant',
    text: m.text,
    at: m.created_at ? new Date(m.created_at).getTime() : undefined,
  }))
}

function toApiHistory(messages) {
  return (messages || [])
    .filter((m) => m.role === 'user' || (m.role === 'assistant' && !isEphemeralAssistant(m)))
    .map((m) => ({ role: m.role, text: m.text }))
}

function createUserMessage(text, at = Date.now(), extras = {}) {
  return { id: createMessageId(), role: 'user', text, at, ...extras }
}

function createAssistantMessage(text, { ephemeral = false, at = Date.now(), modeId, id } = {}) {
  return {
    id: id || createMessageId(),
    role: 'assistant',
    text,
    at,
    ...(ephemeral ? { ephemeral: true } : {}),
    ...(modeId ? { modeId: resolveSelectableModeId(modeId) } : {}),
  }
}

function createSystemNotice(text, at = Date.now(), extras = {}) {
  const options = at && typeof at === 'object' ? at : extras
  const timestamp = at && typeof at === 'object' ? options.at || Date.now() : at
  return {
    id: createMessageId(),
    role: 'system',
    text,
    at: timestamp,
    ephemeral: true,
    retryable: Boolean(options.retryable),
  }
}

const PROVIDER_ERROR_COPY = "Couldn't respond just now. Please try again."

function dropStreamingAssistant(list, assistantAt) {
  const next = [...(list || [])]
  const last = next[next.length - 1]
  if (last?.role === 'assistant' && last.at === assistantAt) next.pop()
  return next
}

function stripFailedTail(list) {
  const next = [...(list || [])]
  while (next.length && next[next.length - 1]?.role === 'system') next.pop()
  const last = next[next.length - 1]
  if (last?.role === 'assistant' && !String(last.text || '').trim()) next.pop()
  return next
}

function guestTestHeaders() {
  if (typeof window === 'undefined' || process.env.NODE_ENV === 'production') return {}
  const stub = window.__PARLE_V2_STUB
  if (!stub) return {}
  return { 'x-parle-v2-stub': String(stub) }
}

const CLIENT_STREAM_WATCHDOG_MS = 45_000

function armReplyWatchdog(controller, ms = CLIENT_STREAM_WATCHDOG_MS) {
  const state = { timedOut: false, timer: null }
  state.timer = setTimeout(() => {
    state.timedOut = true
    try {
      controller.abort()
    } catch {
      /* ignore */
    }
  }, ms)
  return state
}

function clearReplyWatchdog(state) {
  if (state?.timer) clearTimeout(state.timer)
}

function getGreetingDisplayName(user) {
  return greetingDisplayName(user)
}

function pickGreetingVariant(variants) {
  return variants[Math.floor(Math.random() * variants.length)]
}

function buildHomeGreeting(user, isAuthed) {
  const displayName = isAuthed ? getGreetingDisplayName(user) : null
  if (displayName) return `${displayName}, how are you doing?`
  return 'How are you doing?'
}

function buildTimeGreeting(user, isAuthed) {
  const hour = new Date().getHours()
  const displayName = isAuthed ? getGreetingDisplayName(user) : null
  const nameSuffix = displayName ? `, ${displayName}` : ''

  if (hour >= 5 && hour < 12) {
    return pickGreetingVariant([
      `Good morning${nameSuffix}.`,
      `Morning${nameSuffix}.`,
      `Hey${nameSuffix}. Good morning.`,
    ])
  }
  if (hour >= 12 && hour < 18) {
    return pickGreetingVariant([
      `Hey${nameSuffix}. What's going on?`,
      `What's on your mind${nameSuffix}?`,
      `How's your day going${nameSuffix}?`,
    ])
  }
  if (hour >= 18 && hour < 22) {
    return pickGreetingVariant([
      `Hey${nameSuffix}. How's your evening?`,
      `How's tonight treating you${nameSuffix}?`,
      `What's going on tonight${nameSuffix}?`,
      `Feeling down${nameSuffix}?`,
    ])
  }
  return pickGreetingVariant([
    `Rough night${nameSuffix}?`,
    `Tough day${nameSuffix}?`,
    `Feeling down${nameSuffix}?`,
    `Still up${nameSuffix}?`,
    `Can't sleep${nameSuffix}?`,
  ])
}

function isDefaultSessionTitle(title) {
  return /^New Chat(\s\(\d+\))?$/.test(String(title || '').trim())
}

function hasUserMessages(msgs) {
  return (msgs || []).some((m) => m.role === 'user')
}

function isViewingArchive(activeSessionId) {
  return Boolean(
    activeSessionId &&
      activeSessionId !== CURRENT_SESSION_ID &&
      getChatArchiveById(activeSessionId),
  )
}

function isActiveLiveSession(activeSessionId) {
  return activeSessionId === CURRENT_SESSION_ID || activeSessionId == null
}

function shouldArchiveLiveChat(activeSessionId, currentMessages) {
  if (!hasUserMessages(currentMessages)) return false
  if (isViewingArchive(activeSessionId)) return false
  return isActiveLiveSession(activeSessionId)
}

function resolveSessionStorageKey(activeSessionId, sessionId) {
  if (activeSessionId && activeSessionId !== CURRENT_SESSION_ID) {
    return activeSessionId
  }
  return sessionId
}

function parseGuestUsageRemaining(res, data) {
  const header = res?.headers?.get?.('X-Parle-Usage-Remaining')
  if (header != null && header !== '') {
    const remaining = Number(header)
    if (Number.isFinite(remaining)) return Math.max(0, remaining)
  }
  if (data?.error === 'daily_limit_reached') {
    const remaining = Number(data.remaining)
    return Number.isFinite(remaining) ? Math.max(0, remaining) : 0
  }
  if (data?.remaining != null) {
    const remaining = Number(data.remaining)
    if (Number.isFinite(remaining)) return Math.max(0, remaining)
  }
  return null
}

function formatGuestUsageResetTime() {
  // TEMP: keep in sync with GUEST_LIMIT_WINDOW_MS in lib/usageTracking.js
  const windowMs = 4 * 60 * 60 * 1000
  const reset = new Date((Math.floor(Date.now() / windowMs) + 1) * windowMs)
  return reset.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' })
}

function GuestUsageHint({ remaining }) {
  if (remaining == null || remaining <= 0 || remaining > 5) return null

  return (
    <div className="parle-chat__composer-notice" role="status">
      <div className="parle-chat__composer-notice-bar">
        <p className="parle-chat__composer-notice-text">
          {remaining} {remaining === 1 ? 'message' : 'messages'} left until {formatGuestUsageResetTime()}. Don&apos;t end the conversation here.
        </p>
        <Link href="/register" className="parle-chat__composer-notice-action">
          Sign up
        </Link>
      </div>
    </div>
  )
}

function GuestLimitBlock() {
  return (
    <div className="parle-chat__input-wrap">
      <div className="parle-chat__composer-lock" role="status" aria-live="polite">
        <Clock
          size={16}
          strokeWidth={1.75}
          className="parle-chat__composer-lock-icon"
          aria-hidden
        />
        <p className="parle-chat__composer-lock-text">
          Your free messages return at {formatGuestUsageResetTime()}.
        </p>
        <Link href="/register" className="parle-chat__composer-lock-action">
          Sign up
        </Link>
      </div>
    </div>
  )
}

function buildSidebarSessionList({
  visibleMessages,
  activeSessionId,
  liveSessionTitle,
  isAuthed,
  serverConversations,
  conversationTitles,
  guestConversations,
}) {
  if (isAuthed) {
    return (serverConversations || [])
      .filter((row) => isPersistedConversationRow(row) || row.id === activeSessionId)
      .map((row) => ({
        id: row.id,
        title: sidebarConversationTitle({
          row,
          activeSessionId,
          liveSessionTitle,
          conversationTitles,
          fallback: LIVE_SESSION_TITLE,
        }),
        loadable: true,
        deletable: false,
        archivable: true,
        renamable: false,
      }))
  }
  const items = (guestConversations || [])
    .filter((row) => hasUserMessages(row.messages))
    .map((row) => ({
      id: row.id,
      title:
        (row.id === activeSessionId ? liveSessionTitle : row.title)
        || LIVE_SESSION_TITLE,
      loadable: true,
      deletable: true,
      renamable: true,
      updatedAt: row.updatedAt,
    }))

  const hasUserMessageInLiveSession = hasUserMessages(visibleMessages)
  const viewingArchive = isViewingArchive(activeSessionId)
  const showLiveEntry =
    hasUserMessageInLiveSession
    && isActiveLiveSession(activeSessionId)
    && !viewingArchive
    && !items.some((row) => row.id === activeSessionId)

  if (showLiveEntry) {
    items.unshift({
      id: activeSessionId && activeSessionId !== CURRENT_SESSION_ID
        ? activeSessionId
        : CURRENT_SESSION_ID,
      title: liveSessionTitle,
      loadable: true,
      deletable: true,
      renamable: true,
    })
  }

  const seen = new Set()
  return items
    .filter(({ id }) => {
      if (seen.has(id)) return false
      seen.add(id)
      return true
    })
    .map(({ id, title, loadable, deletable, archivable, renamable }) => ({
      id,
      title,
      loadable,
      deletable: Boolean(deletable),
      archivable: Boolean(archivable),
      renamable: Boolean(renamable),
    }))
}

async function consumeChatStream(res, onUpdate, signal) {
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let reply = ''

  const abortError = () => {
    const error = new Error('Aborted')
    error.name = 'AbortError'
    return error
  }

  try {
    if (signal?.aborted) throw abortError()

    while (true) {
      if (signal?.aborted) throw abortError()
      const { done, value } = await reader.read()
      if (signal?.aborted) throw abortError()
      if (done) break

      buffer += decoder.decode(value, { stream: true })
      const events = buffer.split('\n\n')
      buffer = events.pop() || ''

      for (const event of events) {
        const line = event.split('\n').find((entry) => entry.startsWith('data:'))
        if (!line) continue

        let payload
        try {
          payload = JSON.parse(line.slice(5).trim())
        } catch {
          continue
        }

        if (payload.error && !payload.delta) {
          const error = new Error(String(payload.error))
          error.code = payload.error
          error.recoverable = payload.retryable !== false
          error.partial = Boolean(payload.partial)
          error.retryable = payload.retryable !== false
          throw error
        }
        if (payload.delta) {
          reply += payload.delta
          onUpdate(reply)
        }
        if (payload.done) {
          reply = payload.reply || reply
          onUpdate(reply, payload)
        }
      }
    }

    return reply
  } finally {
    if (signal?.aborted) {
      try {
        await reader.cancel()
      } catch {
        /* ignore */
      }
    }
  }
}

function splitAssistantParagraphs(text) {
  const raw = String(text || '').trim()
  if (!raw) return []
  const parts = (/\n{2,}/.test(raw) ? raw.split(/\n{2,}/) : raw.split(/\n/))
    .map((part) => part.trim())
    .filter(Boolean)
  return parts
}

function renderParagraphContent(text) {
  return parseBoldSegments(text).map((segment, index) =>
    segment.type === 'bold' ? (
      <strong key={index}>{segment.value}</strong>
    ) : (
      segment.value
    ),
  )
}

function AssistantBody({ text }) {
  const paragraphs = splitAssistantParagraphs(text)

  if (!paragraphs.length) return null

  return (
    <div className="parle-chat-msg__body">
      {paragraphs.map((paragraph, index) => (
        <p key={index} className="parle-chat-msg__paragraph">
          {renderParagraphContent(paragraph)}
        </p>
      ))}
    </div>
  )
}

function UserMessageBubble({
  msg,
  messageIndex,
  disabled,
  compactActions = false,
  onEdit,
  onResend,
  onBranchChange,
  presentation = 'chat',
  selected = false,
  highlighted = false,
}) {
  const [editing, setEditing] = useState(false)
  const [draft, setDraft] = useState(msg.text)
  const [copied, setCopied] = useState(false)
  const [actionsOpen, setActionsOpen] = useState(false)
  const [expanded, setExpanded] = useState(false)
  const longMessage = isLongText(msg.text)
  const textareaRef = useRef(null)
  const copiedTimerRef = useRef(null)
  const branchCount = msg.branches?.length ?? 0
  const activeBranch = msg.activeBranch ?? Math.max(branchCount - 1, 0)
  const showBranchNav = branchCount > 1
  const canEdit = Boolean(onEdit) && Boolean(onResend) && msg.text !== '[Image attached]'

  useEffect(() => {
    setDraft(msg.text)
  }, [msg.text])

  useEffect(() => {
    if (!editing || !textareaRef.current) return
    textareaRef.current.focus()
    const len = textareaRef.current.value.length
    textareaRef.current.setSelectionRange(len, len)
  }, [editing])

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    }
  }, [])

  async function copyMessage() {
    const text = String(msg.text || '').trim()
    if (!text) return

    try {
      await navigator.clipboard.writeText(text)
    } catch {
      try {
        const el = document.createElement('textarea')
        el.value = text
        el.setAttribute('readonly', '')
        el.style.position = 'fixed'
        el.style.left = '-9999px'
        document.body.appendChild(el)
        el.select()
        document.execCommand('copy')
        document.body.removeChild(el)
      } catch {
        return
      }
    }

    setCopied(true)
    if (copiedTimerRef.current) clearTimeout(copiedTimerRef.current)
    copiedTimerRef.current = setTimeout(() => setCopied(false), 2000)
  }

  function startEdit() {
    setDraft(msg.text)
    setEditing(true)
  }

  function cancelEdit() {
    setDraft(msg.text)
    setEditing(false)
  }

  function saveEdit() {
    const trimmed = String(draft || '').trim()
    if (!trimmed) return
    if (trimmed === msg.text) {
      setEditing(false)
      return
    }
    onEdit(messageIndex, trimmed)
    setEditing(false)
  }

  if (editing) {
    return (
      <article className="parle-chat-msg parle-chat-msg--user parle-chat-msg--editing">
        <div className="parle-chat-msg__edit-wrap">
          <textarea
            ref={textareaRef}
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault()
                saveEdit()
              }
              if (e.key === 'Escape') {
                e.preventDefault()
                cancelEdit()
              }
            }}
            rows={3}
            className="parle-chat-msg__edit-input"
            aria-label="Edit message"
          />
          <div className="parle-chat-msg__edit-actions">
            <button
              type="button"
              onClick={cancelEdit}
              className="parle-chat-msg__action-btn"
              aria-label="Cancel edit"
            >
              <X size={16} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              onClick={saveEdit}
              className="parle-chat-msg__action-btn parle-chat-msg__action-btn--primary"
              aria-label="Save edit"
            >
              <Check size={16} strokeWidth={1.75} />
            </button>
          </div>
        </div>
      </article>
    )
  }

  const inFocus = presentation === 'focus-short' || presentation === 'focus-long'
  const focusLabel = presentation === 'focus-short' || msg.origin === 'voice' ? 'You shared' : 'You'

  return (
    <article
      className={cn(
        'parle-chat-msg parle-chat-msg--user parle-canvas-user',
        presentation === 'focus-short' && 'parle-canvas-user--short',
        presentation === 'focus-long' && 'parle-canvas-user--long',
        selected && 'is-selected',
        highlighted && 'is-highlight',
      )}
      data-message-id={msg.id}
    >
      <p className="parle-canvas-user__label">
        {focusLabel}
        {msg.origin === 'voice' ? (
          <span className="parle-chat-msg__voice-label">
            <Mic size={12} strokeWidth={2} aria-hidden />
            Voice
          </span>
        ) : null}
      </p>
      <div className={cn('parle-canvas-user__panel', longMessage && !expanded && 'is-collapsed')}>
        {msg.text}
      </div>
      {longMessage ? (
        <button type="button" className="parle-canvas-more" onClick={() => setExpanded((open) => !open)}>
          {expanded ? 'Show less' : 'Read full message'}
        </button>
      ) : null}
      {inFocus ? null : (
      <div className="parle-chat-msg__user-actions">
        {compactActions && !showBranchNav ? (
          <button
            type="button"
            className="parle-chat-msg__action-btn"
            onClick={() => setActionsOpen((open) => !open)}
            aria-expanded={actionsOpen}
            aria-label={actionsOpen ? 'Hide message actions' : 'Message actions'}
            title="Message actions"
          >
            <MoreHorizontal size={15} strokeWidth={1.75} />
          </button>
        ) : null}
        {showBranchNav && (
          <div className="parle-chat-msg__branch-nav" aria-label="Message versions">
            <button
              type="button"
              className="parle-chat-msg__action-btn"
              disabled={disabled || activeBranch <= 0}
              onClick={() => onBranchChange(messageIndex, activeBranch - 1)}
              aria-label="Previous version"
            >
              <ChevronLeft size={16} strokeWidth={1.75} />
            </button>
            <span className="parle-chat-msg__branch-label">
              {activeBranch + 1}/{branchCount}
            </span>
            <button
              type="button"
              className="parle-chat-msg__action-btn"
              disabled={disabled || activeBranch >= branchCount - 1}
              onClick={() => onBranchChange(messageIndex, activeBranch + 1)}
              aria-label="Next version"
            >
              <ChevronRight size={16} strokeWidth={1.75} />
            </button>
          </div>
        )}
        {(compactActions ? actionsOpen : true) && (
          <>
        <button
          type="button"
          className={cn(
            'parle-chat-msg__action-btn',
            copied && 'parle-chat-msg__action-btn--primary',
          )}
          onClick={copyMessage}
          disabled={disabled}
          aria-label={copied ? 'Copied' : 'Copy message'}
          title={copied ? 'Copied' : 'Copy'}
        >
          {copied ? (
            <Check size={15} strokeWidth={1.75} />
          ) : (
            <Copy size={15} strokeWidth={1.75} />
          )}
        </button>
        {canEdit && (
          <>
            <button
              type="button"
              className="parle-chat-msg__action-btn"
              disabled={disabled}
              onClick={() => onResend(messageIndex)}
              aria-label="Resend message"
              title="Resend"
            >
              <RotateCcw size={15} strokeWidth={1.75} />
            </button>
            <button
              type="button"
              className="parle-chat-msg__action-btn"
              disabled={disabled}
              onClick={startEdit}
              aria-label="Edit message"
              title="Edit"
            >
              <Pencil size={15} strokeWidth={1.75} />
            </button>
          </>
        )}
          </>
        )}
      </div>
      )}
    </article>
  )
}

const Bubble = memo(function Bubble({
  msg,
  messageIndex,
  thinking,
  isAuthed,
  compactActions = false,
  conversationId,
  incomplete = false,
  onEditUserMessage,
  onResendUserMessage,
  onBranchChange,
  onPreference,
  onRetryFailedReply,
  presentation = 'chat',
  selected = false,
  highlighted = false,
}) {
  if (msg.role === 'user') {
    return (
      <UserMessageBubble
        msg={msg}
        messageIndex={messageIndex}
        disabled={thinking}
        compactActions={compactActions}
        onEdit={onEditUserMessage}
        onResend={onResendUserMessage}
        onBranchChange={onBranchChange}
        presentation={presentation}
        selected={selected}
        highlighted={highlighted}
      />
    )
  }

  if (msg.role === 'assistant') {
    const showFeedback = !msg.ephemeral && String(msg.text || '').trim().length > 0
    const shortFocus = presentation === 'focus-short'

    return (
      <article
        className={cn(
          'parle-chat-msg parle-chat-msg--assistant parle-canvas-assistant',
          shortFocus && 'parle-canvas-assistant--short',
          presentation === 'focus-long' && 'parle-canvas-assistant--long',
          selected && 'is-selected',
          highlighted && 'is-highlight',
        )}
        data-message-id={msg.id}
      >
        <div className={shortFocus ? 'parle-canvas-assistant__brand-row' : 'parle-canvas-assistant__brand'}>
          <ParleLogo variant="icon" size="sm" showText={false} />
          {shortFocus ? <p className="parle-canvas-assistant__name">parlé</p> : null}
        </div>
        <div>
          {shortFocus ? null : <p className="parle-canvas-assistant__name">parlé</p>}
          <AssistantBody text={msg.text} />
          {showFeedback ? (
            <CanvasAssistantActions
              messageId={msg.id}
              modeId={msg.modeId}
              isAuthed={isAuthed}
              disabled={thinking}
              incomplete={incomplete}
              text={msg.text}
              conversationId={conversationId}
              onPreference={onPreference}
            />
          ) : null}
        </div>
      </article>
    )
  }

  if (msg.role === 'system') {
    return (
      <p className="parle-chat-system-notice" role="status">
        <span>{msg.text}</span>
        {msg.retryable && onRetryFailedReply ? (
          <button type="button" className="parle-chat-retry" onClick={onRetryFailedReply}>
            Retry
          </button>
        ) : null}
      </p>
    )
  }

  return null
}, function bubblePropsEqual(prev, next) {
  return (
    prev.msg === next.msg &&
    prev.thinking === next.thinking &&
    prev.incomplete === next.incomplete &&
    prev.messageIndex === next.messageIndex &&
    prev.compactActions === next.compactActions &&
    prev.isAuthed === next.isAuthed &&
    prev.conversationId === next.conversationId &&
    prev.presentation === next.presentation &&
    prev.selected === next.selected &&
    prev.highlighted === next.highlighted &&
    prev.onRetryFailedReply === next.onRetryFailedReply
  )
})

function OlderAssistantActions({ messageId, modeId, isAuthed, disabled }) {
  const [open, setOpen] = useState(false)
  return (
    <div className="parle-msg-feedback">
      <button
        type="button"
        className="parle-chat-msg__action-btn"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        aria-label={open ? 'Hide reply feedback' : 'Reply feedback'}
        title="Reply feedback"
      >
        <MoreHorizontal size={15} strokeWidth={1.75} />
      </button>
      {open ? (
        <MessageFeedbackActions
          messageId={messageId}
          modeId={modeId}
          isAuthed={isAuthed}
          disabled={disabled}
        />
      ) : null}
    </div>
  )
}

function TypingIndicator() {
  return (
    <article className="parle-chat-msg parle-chat-msg--assistant parle-canvas-assistant parle-canvas-thinking">
      <ReplyGeneratingDots />
    </article>
  )
}

function EmptyStateQuickPrompts({ onSelect, disabled, exiting }) {
  return (
    <div
      className={cn(
        'parle-chat-empty-state__quick-prompts',
        exiting && 'parle-chat-empty-state__quick-prompts--exit',
      )}
      role="group"
      aria-label="Quick prompts"
    >
      {EMPTY_STATE_QUICK_PROMPTS.map(({ text, icon: Icon }) => (
        <button
          key={text}
          type="button"
          disabled={disabled}
          onClick={() => onSelect(text)}
          className="parle-chat-empty-state__quick-prompt"
        >
          <span className="parle-chat-empty-state__quick-icon" aria-hidden>
            <Icon size={20} strokeWidth={1.6} />
          </span>
          <span className="parle-chat-empty-state__quick-label">{text}</span>
        </button>
      ))}
    </div>
  )
}

function createSessionState() {
  return {
    sessionId: typeof crypto !== 'undefined' && crypto.randomUUID ? crypto.randomUUID() : String(Date.now()),
    startedAt: Date.now(),
    startingMode: null,
    modeSwitchCount: 0,
    userMessages: [],
    lastAssistantAt: null,
    silenceAfterResponseCount: 0,
    repeatSentimentDetected: false,
    stopContactMessageCount: 0,
    ended: false,
    titleAutoGenerated: false,
    titleManuallyRenamed: false,
    hasUserActivitySinceOpen: false,
  }
}

export default function HavenChat() {
  const router = useRouter()
  const [messages, setMessages] = useState([])
  const [historyLoading, setHistoryLoading] = useState(true)
  const [authResolved, setAuthResolved] = useState(false)
  const [sessionEnded, setSessionEnded] = useState(false)
  const [composerRestore, setComposerRestore] = useState(null)
  const composerDraftRef = useRef('')
  const [loadingRevision, setLoadingRevision] = useState(0)
  const scrollRef = useRef(null)
  const followScrollRef = useRef(true)
  const persistRunnerRef = useRef(null)
  const guestPersistChainRef = useRef(Promise.resolve())
  const streamBatcherRef = useRef(null)
  const [chatMode, setChatMode] = useState(null)
  const [isAuthed, setIsAuthed] = useState(false)
  const [memoryEnabled, setMemoryEnabled] = useState(false)
  const [returningOpening, setReturningOpening] = useState(null)
  const [guestBannerDismissed, setGuestBannerDismissed] = useState(false)
  const [guestUsageRemaining, setGuestUsageRemaining] = useState(null)
  const [guestConversations, setGuestConversations] = useState([])
  const [guestStorageError, setGuestStorageError] = useState('')
  const [guestPersistenceMode, setGuestPersistenceMode] = useState('idb')
  const [guestImportOpen, setGuestImportOpen] = useState(false)
  const [guestImportBusy, setGuestImportBusy] = useState(false)
  const [guestImportError, setGuestImportError] = useState('')
  const [guestImportResult, setGuestImportResult] = useState(null)
  const [guestImportOffer, setGuestImportOffer] = useState({ conversations: [], moments: [] })
  const guestImportInflightRef = useRef(false)
  const guestImportChannelRef = useRef(null)
  const guestRevisionRef = useRef({})
  const [imageAttachConsent, setImageAttachConsent] = useState(false)
  const [stopContactPhase, setStopContactPhase] = useState(null)
  const [isNewSession, setIsNewSession] = useState(true)
  const [user, setUser] = useState(null)
  const [sidebarSessions, setSidebarSessions] = useState([])
  const [activeSessionId, setActiveSessionId] = useState(null)
  const [serverConversations, setServerConversations] = useState([])
  const [archivedConversations, setArchivedConversations] = useState([])
  const [legacyHistory, setLegacyHistory] = useState(null)
  const [legacyCursor, setLegacyCursor] = useState(null)
  const [legacyHasMore, setLegacyHasMore] = useState(false)
  const [legacyVersion, setLegacyVersion] = useState(null)
  const [legacyLoadingMore, setLegacyLoadingMore] = useState(false)
  const [legacyStale, setLegacyStale] = useState(false)
  const [generationRecovery, setGenerationRecovery] = useState(false)
  const [v2WritesOn, setV2WritesOn] = useState(false)
  const [historySaveFrozen, setHistorySaveFrozen] = useState(false)
  const [generationReadOnly, setGenerationReadOnly] = useState(false)
  const [incompleteStream, setIncompleteStream] = useState(null)
  const [conversationTitles, setConversationTitles] = useState({})
  const [archivesRevision, setArchivesRevision] = useState(0)
  const [liveSessionTitle, setLiveSessionTitle] = useState(LIVE_SESSION_TITLE)
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false)
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [canvasView, setCanvasView] = useState('chat')
  const [exploreOpen, setExploreOpen] = useState(false)
  const [focusIndex, setFocusIndex] = useState(0)
  const [pendingDelete, setPendingDelete] = useState(null)
  const [deleteMomentsCount, setDeleteMomentsCount] = useState(0)
  const [threadSelectIds, setThreadSelectIds] = useState([])
  const [highlightId, setHighlightId] = useState(null)
  const [headerMenuOpen, setHeaderMenuOpen] = useState(false)
  const [conversationUnavailable, setConversationUnavailable] = useState(false)
  const sidebarBeforeFocusRef = useRef(false)
  const [onboardingAnswered, setOnboardingAnswered] = useState(true)
  const [onboardingReason, setOnboardingReason] = useState(null)
  const [onboardingSheetOpen, setOnboardingSheetOpen] = useState(false)

  useEffect(() => {
    if (!onboardingSheetOpen) return undefined
    const id = window.requestAnimationFrame(() => {
      const save = document.querySelector(
        'button[aria-label="Save to Moments"], button[aria-label^="Save to Moments"]',
      )
      save?.scrollIntoView({ block: 'center', inline: 'nearest' })
    })
    return () => window.cancelAnimationFrame(id)
  }, [onboardingSheetOpen])
  const [voiceEpoch, setVoiceEpoch] = useState(0)
  const [productPulseVisible, setProductPulseVisible] = useState(false)
  const lastAssistantDoneAtRef = useRef(0)
  const pendingReplyRef = useRef(null)
  const lastReplySafetyRef = useRef(false)
  const pendingOnboardingAfterCrisisRef = useRef(false)
  const sendInflightRef = useRef(false)
  const lastSendRef = useRef(null)
  const [pendingModeId, setPendingModeId] = useState(DEFAULT_MODE.id)
  const [entryExiting, setEntryExiting] = useState(false)
  const sessionRef = useRef(createSessionState())
  const greetingPickRef = useRef(false)
  const [emptyGreeting, setEmptyGreeting] = useState('')
  const messagesRef = useRef(messages)
  const liveSessionTitleRef = useRef(LIVE_SESSION_TITLE)
  const activeSessionIdRef = useRef(activeSessionId)
  const chatModeRef = useRef(chatMode)
  const pendingModeIdRef = useRef(pendingModeId)
  const isAuthedRef = useRef(isAuthed)
  const loadingSessionsRef = useRef(new Set())
  const replyAbortRef = useRef(null)
  const sessionOpGenRef = useRef(0)
  const selectGenRef = useRef(0)
  const creatingConversationRef = useRef(false)
  const creatingPromiseRef = useRef(null)
  const liveClearedRef = useRef(false)
  messagesRef.current = messages
  liveSessionTitleRef.current = liveSessionTitle
  activeSessionIdRef.current = resolveActiveConversationRef({
    creating: creatingConversationRef.current,
    createPending: Boolean(creatingPromiseRef.current),
    renderedId: activeSessionId,
    rememberedId: activeSessionIdRef.current,
  })
  chatModeRef.current = chatMode
  pendingModeIdRef.current = pendingModeId
  isAuthedRef.current = isAuthed
  const legacyWrapId = legacyHistory?.conversation?.id || null

  function isLegacyHistoryId(id) {
    return Boolean(legacyWrapId && id && id === legacyWrapId)
  }

  function applyLegacyTranscript(payload, conversationId, userId, { bump = true } = {}) {
    rememberSelectedConversation(conversationId, userId, { bump })
    setMessages(mapConversationMessages(payload))
    setLegacyCursor(payload?.nextCursor || null)
    setLegacyHasMore(Boolean(payload?.hasMore))
    setLegacyVersion(payload?.timelineVersion || payload?.conversation?.timelineVersion || null)
    setLegacyStale(Boolean(payload?.stale))
    setIncompleteStream(null)
    applyGenerationState(payload)
    setIsNewSession(false)
    setChatMode(null)
    setStopContactPhase(null)
    setReturningOpening(null)
  }

  function getActiveStorageKey() {
    return resolveSessionStorageKey(activeSessionIdRef.current, sessionRef.current.sessionId)
  }

  function applyGenerationState(payload) {
    if (!payload || !payload.generation) return
    setGenerationRecovery(payload.generation.available === false)
  }

  async function refreshServerConversations() {
    const listed = await listConversations()
    if (listed.unauthorized) return []
    applyGenerationState(listed)
    setServerConversations(listed.conversations)
    return listed.conversations
  }

  async function inspectGuestImportOffer() {
    const store = guestLocalStore || getDefaultGuestLocalStore()
    const hydrated = await store.hydrate().catch(() => ({ conversations: [] }))
    const conversations = eligibleGuestConversations(hydrated.conversations || [])
    const moments = loadGuestMoments()
    const offer = { conversations, moments }
    setGuestImportOffer(offer)
    return offer
  }

  async function openGuestImportDialog({ auto = false, userId } = {}) {
    const authUserId = userId || user?.id
    const offer = await inspectGuestImportOffer()
    if (!offer) return
    setGuestImportError('')
    setGuestImportResult(null)
    if (auto && !shouldAutoOfferImport(authUserId, offer.conversations)) return
    if (!offer.conversations.length && !offer.moments.length) return
    setGuestImportOpen(true)
  }

  function deferGuestImport() {
    const authUserId = user?.id
    if (authUserId) markPrompt(authUserId, { status: 'declined' })
    setGuestImportOpen(false)
    setGuestImportResult(null)
    setGuestImportError('')
  }

  async function confirmGuestImport() {
    if (guestImportInflightRef.current) return
    guestImportInflightRef.current = true
    setGuestImportBusy(true)
    setGuestImportError('')
    try {
      const offer = await inspectGuestImportOffer()
      const payload = buildImportPayload({
        conversations: offer?.conversations || [],
        moments: offer?.moments || [],
        consent: true,
      })
      const res = await fetch('/api/chat/import-guest-conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      })
      const body = await res.json().catch(() => null)
      if (body?.error === 'write_unconfirmed' || (res.status >= 500 && body?.committed)) {
        await refreshServerConversations().catch(() => [])
        setGuestImportError('This screen could not confirm the save. Retry is safe and will not duplicate conversations or Moments.')
        setGuestImportBusy(false)
        guestImportInflightRef.current = false
        return
      }
      if (!res.ok || !body?.ok) {
        if (res.status === 401) {
          setGuestImportError('You were signed out before the import finished. Nothing was marked complete. Retry is safe if some chats already saved.')
        } else if (res.status >= 500) {
          setGuestImportError('Could not confirm a save. Your browser copies are still here. Retry is safe and will not duplicate.')
        } else {
          setGuestImportError(body?.error === 'consent_required'
            ? 'Import needs your confirmation.'
            : 'Could not import right now. Your browser copies are still here.')
        }
        setGuestImportBusy(false)
        guestImportInflightRef.current = false
        return
      }
      await refreshServerConversations().catch(() => [])
      const importedIds = (body.mappings || []).map((row) => row.guestId).filter(Boolean)
      const authUserId = user?.id
      if (authUserId) {
        const prior = promptRecord(authUserId)?.importedGuestIds || []
        markPrompt(authUserId, {
          status: 'imported',
          importedGuestIds: [...new Set([...prior, ...importedIds])],
        })
      }
      const firstId = body.mappings?.[0]?.conversationId
      setGuestImportResult(body)
      setGuestImportBusy(false)
      guestImportInflightRef.current = false
      try {
        guestImportChannelRef.current?.postMessage({ type: 'done', result: body })
      } catch {
        /* ignore */
      }
      if (firstId) {
        rememberSelectedConversation(firstId, authUserId)
        void handleSelectSession({ id: firstId, loadable: true }).catch(() => {})
      }
    } catch {
      setGuestImportError('Could not confirm a save. Your browser copies are still here. Retry is safe and will not duplicate.')
      setGuestImportBusy(false)
    } finally {
      guestImportInflightRef.current = false
    }
  }

  async function refreshArchivedConversations() {
    const listed = await listConversations({ status: 'archived' })
    if (listed.unauthorized) return []
    setArchivedConversations(listed.conversations)
    return listed.conversations
  }

  function rememberSelectedConversation(conversationId, userId = user?.id, { bump = true } = {}) {
    if (bump && conversationId !== activeSessionIdRef.current) {
      selectGenRef.current += 1
    }
    if (conversationId) setConversationUnavailable(false)
    if (userId) saveSelectedConversationId(userId, conversationId)
    else persistConversationUrl(conversationId)
    setActiveSessionId(conversationId)
    activeSessionIdRef.current = conversationId
  }

  function applyLoadedConversationTitle(payload, conversationId, titles = conversationTitles) {
    const stored = conversationId ? titles?.[conversationId] : ''
    const fromServer = payload?.conversation?.title || payload?.title
    const next = String(stored || fromServer || '').trim()
    if (next && !isDefaultSessionTitle(next)) setLiveSessionTitle(next)
    else setLiveSessionTitle(LIVE_SESSION_TITLE)
  }

  function applyConversationUnavailable() {
    setConversationUnavailable(true)
    setMessages([])
    setChatMode(null)
    setPendingModeId(getPreferredModeId(DEFAULT_MODE.id))
    setIsNewSession(false)
    setActiveSessionId(null)
    activeSessionIdRef.current = null
    setLiveSessionTitle(LIVE_SESSION_TITLE)
    sessionRef.current = createSessionState()
  }

  function applyGuestConversationRecord(row, { bump = true } = {}) {
    if (!row) return
    guestRevisionRef.current[row.id] = row.revision
    rememberSelectedConversation(row.id, null, { bump })
    if (!pendingReplyRef.current) {
      setMessages(row.messages || [])
      setIsNewSession(!(row.messages || []).length)
      const modeId = row.modeId || row.pendingModeId
      if (modeId) {
        const mode = getSelectableModeById(modeId)
        setChatMode({ id: mode.id, style: mode.style, mood: mode.mood })
        setPendingModeId(mode.id)
      }
      if (row.title && !isDefaultSessionTitle(row.title)) {
        setLiveSessionTitle(row.title)
      }
      if (row.canvasView === 'focus' || row.canvasView === 'chat') {
        setCanvasView(row.canvasView)
      }
    }
    void guestLocalStore?.setSelectedId(row.id)
  }

  async function ensureGuestConversationId(modeId) {
    const current = activeSessionIdRef.current
    if (current && current !== CURRENT_SESSION_ID) return current
    const store = guestLocalStore || getDefaultGuestLocalStore()
    const created = await store.create({ modeId: modeId || pendingModeIdRef.current || 'cross' })
    if (!created.ok || !created.conversation) {
      setGuestStorageError(guestStorageErrorMessage(created.code))
      const fallbackId = `guest-memory-${Date.now()}`
      rememberSelectedConversation(fallbackId, null)
      return fallbackId
    }
    guestRevisionRef.current[created.conversation.id] = created.revision
    rememberSelectedConversation(created.conversation.id, null)
    await store.setSelectedId(created.conversation.id)
    setGuestConversations(await store.list())
    return created.conversation.id
  }

  async function persistGuestTranscript({ chatModeId, canvasView: nextView } = {}) {
    const run = async () => {
      const store = guestLocalStore || getDefaultGuestLocalStore()
      if (liveClearedRef.current) return
      const current = messagesRef.current || []
      if (!hasUserMessages(current)) return
      const id = await ensureGuestConversationId(chatModeId || chatModeRef.current?.id)
      if (liveClearedRef.current) return
      const live = messagesRef.current || current
      const expected = guestRevisionRef.current[id]
      const payload = {
        id,
        title: liveSessionTitleRef.current,
        modeId: chatModeId || chatModeRef.current?.id || null,
        pendingModeId: pendingModeIdRef.current,
        messages: live,
        canvasView: nextView || canvasView,
      }
      let result = await store.put(payload, { expectedRevision: expected == null ? null : expected })
      if (!result.ok && result.code === 'stale' && result.existing) {
        guestRevisionRef.current[id] = result.existing.revision
        result = await store.put(
          { ...payload, messages: messagesRef.current || live },
          { expectedRevision: result.existing.revision },
        )
      }
      if (!result.ok && result.code === 'stale' && result.existing) {
        if (pendingReplyRef.current || sendInflightRef.current) {
          guestRevisionRef.current[id] = result.existing.revision
          return
        }
        applyGuestConversationRecord(result.existing, { bump: false })
        setGuestStorageError(guestStorageErrorMessage('stale'))
        return
      }
      if (!result.ok) {
        setGuestStorageError(guestStorageErrorMessage(result.code))
        if (result.mode) setGuestPersistenceMode(result.mode)
        return
      }
      guestRevisionRef.current[id] = result.revision
      if (result.mode === 'memory') {
        setGuestStorageError(guestStorageErrorMessage('unavailable'))
      } else {
        setGuestStorageError('')
      }
      if (result.mode) setGuestPersistenceMode(result.mode)
      setGuestConversations(await store.list())
    }
    const next = guestPersistChainRef.current.then(run, run)
    guestPersistChainRef.current = next.catch(() => {})
    return next
  }

  async function ensureActiveConversationId(modeId) {
    const current = activeSessionIdRef.current
    if (current && current !== CURRENT_SESSION_ID && !isLegacyHistoryId(current)) return current
    const created = await createConversation(modeId || 'cross')
    rememberSelectedConversation(created.id)
    await refreshServerConversations().catch(() => {})
    return created.id
  }

  function isViewingStorageKey(storageKey) {
    return getActiveStorageKey() === storageKey
  }

  function isActiveSessionLoading() {
    return loadingSessionsRef.current.has(getActiveStorageKey())
  }

  function isStorageKeyLoading(storageKey) {
    return loadingSessionsRef.current.has(storageKey)
  }

  function startSessionLoading(storageKey) {
    loadingSessionsRef.current.add(storageKey)
    setLoadingRevision((n) => n + 1)
  }

  function stopSessionLoading(storageKey) {
    if (!loadingSessionsRef.current.has(storageKey)) return
    loadingSessionsRef.current.delete(storageKey)
    setLoadingRevision((n) => n + 1)
  }

  function bumpSessionOpGen() {
    sessionOpGenRef.current += 1
    return sessionOpGenRef.current
  }

  function abortInFlightReply() {
    streamBatcherRef.current?.flush()
    persistRunnerRef.current?.flush()
    if (replyAbortRef.current) {
      replyAbortRef.current.abort()
      replyAbortRef.current = null
    }
    loadingSessionsRef.current.clear()
    setLoadingRevision((n) => n + 1)
  }

  function canCommitMessages(storageKey, opGen) {
    return !shouldIgnoreCommit({
      storageKey,
      deletedIds: isArchiveDeleted(storageKey) ? [storageKey] : [],
      opGen,
      currentOpGen: sessionOpGenRef.current,
    })
  }

  function readMessagesForStorageKey(storageKey) {
    if (isViewingStorageKey(storageKey)) {
      return messagesRef.current || []
    }
    const archive = getChatArchiveById(storageKey)
    return archive?.messages || []
  }

  function persistTranscriptNow({ bumpOrder = false, chatModeId } = {}) {
    const current = messagesRef.current || []
    if (isAuthedRef.current) {
      const storageKey = getActiveStorageKey()
      const archive = getChatArchiveById(storageKey)
      if (!archive || isArchiveDeleted(storageKey)) return
      const persisted = current
        .filter((m) => m.role === 'user' || m.role === 'assistant')
        .map(cloneMessage)
      if (!persisted.length) return
      saveChatArchive({
        id: storageKey,
        title: archive.title,
        messages: persisted,
        chatModeId: chatModeId || chatModeRef.current?.id || archive.chatModeId,
        bumpOrder,
      })
      if (bumpOrder) setArchivesRevision((n) => n + 1)
      return
    }
    void persistGuestTranscript({ chatModeId })
  }

  function scheduleTranscriptPersist() {
    persistRunnerRef.current?.schedule()
  }

  function commitMessages(storageKey, updater, { chatModeId, bumpOrder = false, opGen, persist = true } = {}) {
    if (!canCommitMessages(storageKey, opGen)) return readMessagesForStorageKey(storageKey)
    const prev = readMessagesForStorageKey(storageKey)
    const next = typeof updater === 'function' ? updater(prev) : updater
    const archive = getChatArchiveById(storageKey)

    if (persist && archive && isAuthedRef.current && !isArchiveDeleted(storageKey)) {
      saveChatArchive({
        id: storageKey,
        title: archive.title,
        messages: next
          .filter((m) => m.role === 'user' || m.role === 'assistant')
          .map(cloneMessage),
        chatModeId: chatModeId || archive.chatModeId,
        bumpOrder,
      })
      if (bumpOrder) setArchivesRevision((n) => n + 1)
    }

    if (isViewingStorageKey(storageKey)) {
      setMessages(next)
    }

    if (persist && !isAuthedRef.current) {
      messagesRef.current = isViewingStorageKey(storageKey) ? next : messagesRef.current
      void persistGuestTranscript({ chatModeId })
    }

    return next
  }

  const thinking = isActiveSessionLoading()
  void loadingRevision

  useTopProgress(historyLoading)

  useEffect(() => {
    setStoredTheme(THEMES.DARK)
  }, [])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined
    const mq = window.matchMedia('(max-width: 767px)')
    function sync() {
      if (!mq.matches) {
        document.body.classList.remove('body--chat-active')
        return
      }
      const hasUser = messages.some(
        (m) => m.role === 'user' && String(m.text || '').trim(),
      )
      document.body.classList.toggle('body--chat-active', hasUser || thinking)
    }
    sync()
    mq.addEventListener('change', sync)
    return () => {
      mq.removeEventListener('change', sync)
      document.body.classList.remove('body--chat-active')
    }
  }, [messages, thinking])

  useEffect(() => {
    if (historyLoading) return
    if (hasUserMessages(messages)) {
      greetingPickRef.current = false
      return
    }
    if (greetingPickRef.current) return
    if (isAuthed && !user) return
    greetingPickRef.current = true
    setEmptyGreeting(buildHomeGreeting(user, isAuthed))
  }, [messages, user, isAuthed, historyLoading])

  useEffect(() => {
    if (typeof window === 'undefined') return
    try {
      const saved = localStorage.getItem(SIDEBAR_COLLAPSED_KEY)
      if (saved === 'true') setSidebarCollapsed(true)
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

  useEffect(() => {
    let active = true
    const tick = () => {
      fetch('/api/chat/v2-status')
        .then((res) => (res.ok ? res.json() : {}))
        .then((data) => {
          if (!active) return
          setV2WritesOn(data?.writes === true)
          setHistorySaveFrozen(data?.frozen === true)
          setGenerationReadOnly(data?.generationReadOnly === true)
        })
        .catch(() => {
          if (!active) return
          setV2WritesOn(false)
        })
    }
    tick()
    const timer = setInterval(tick, 8000)
    return () => {
      active = false
      clearInterval(timer)
    }
  }, [])

  const visibleMessages = useMemo(
    () => (messages || []).filter((m) => m.role === 'user' || m.role === 'assistant'),
    [messages],
  )

  const sendSessionEnd = useCallback(async () => {
    const session = sessionRef.current
    if (!isAuthed || session.ended) return
    const userMsgs = session.userMessages
    const currentMessages = (messagesRef.current || []).filter(
      (m) => m.role === 'user' || m.role === 'assistant',
    )
    if (!userMsgs.length && !currentMessages.length) return

    session.ended = true
    const avgLen = userMsgs.length
      ? Math.round(userMsgs.reduce((a, m) => a + m.length, 0) / userMsgs.length)
      : 0
    const avgGap = userMsgs.length
      ? Math.round(userMsgs.reduce((a, m) => a + (m.replyGapSeconds || 0), 0) / userMsgs.length)
      : 0
    const durationMin = Math.max(1, Math.round((Date.now() - session.startedAt) / 60000))

    fetch('/api/chat/session-end', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      keepalive: true,
      body: JSON.stringify({
        sessionId: session.sessionId,
        conversationId: resolvedConversationId(activeSessionIdRef.current),
        message_count: currentMessages.length,
        user_avg_message_length: avgLen,
        avg_reply_gap_seconds: avgGap,
        mode_switches: session.modeSwitchCount,
        starting_mode: session.startingMode || getModeLabel(chatMode?.id),
        final_mode: getModeLabel(chatMode?.id),
        silence_after_response_count: session.silenceAfterResponseCount,
        repeat_sentiment_detected: session.repeatSentimentDetected,
        session_length_minutes: durationMin,
      }),
    }).catch(() => null)
  }, [isAuthed, chatMode?.id])

  useEffect(() => {
    let active = true

    async function init() {
      try {
        const authUser = await fetchAuthUser({ force: true })
        if (!active) return

        const authed = Boolean(authUser)
        setIsAuthed(authed)
        setUser(authUser)
        setAuthResolved(true)
        if (!authed && hadAuthSession()) {
          setSessionEnded(true)
          setHistoryLoading(false)
          return
        }
        setSessionEnded(false)

        if (authed) {
          setChatLocalUserId(authUser.id)
          clearGuestSessionToken()
          track('chat_loaded', { authed: true })
          const contextRes = await fetch('/api/chat/context')
          const context = contextRes.ok ? await contextRes.json() : {}

          if (!active) return

          setMemoryEnabled(Boolean(context?.memory_enabled))
          setImageAttachConsent(Boolean(context?.image_attach_consent))
          setOnboardingAnswered(Boolean(context?.onboarding_answered))
          setOnboardingReason(context?.onboarding_reason || null)
          setConversationTitles(loadConversationTitles(authUser.id))

          const [listed, archivedListed, legacyListed] = await Promise.all([
            listConversations(),
            listConversations({ status: 'archived' }),
            listLegacyHistory().catch(() => ({
              conversation: null,
              migration: { state: 'absent' },
            })),
          ])
          if (!active) return
          if (listed.unauthorized) {
            setSessionEnded(true)
            setIsAuthed(false)
            setUser(null)
            setHistoryLoading(false)
            return
          }
          const conversations = listed.conversations
          const archived = (archivedListed.unauthorized ? [] : archivedListed.conversations)
            .filter((row) => row.origin !== 'legacy_timeline')
          setServerConversations(conversations)
          setArchivedConversations(archived)
          setLegacyHistory(legacyListed.unauthorized ? { conversation: null, migration: { state: 'absent' } } : legacyListed)
          applyGenerationState(listed.unauthorized ? null : listed)
          if (!listed.generation) applyGenerationState(legacyListed)
          void openGuestImportDialog({ auto: true, userId: authUser.id })

          const bootGen = (selectGenRef.current += 1)
          const urlId = readConversationIdFromUrl()
          const storedId = loadStoredConversationId(authUser.id)
          const resolved = resolveConversationSelection({
            urlId,
            storedId,
            conversations,
            archivedConversations: archived,
          })

          if (resolved.fetchId) {
            let payload = null
            try {
              payload = await getConversation(resolved.fetchId)
            } catch {
              payload = null
            }
            if (
              !active ||
              !shouldApplyBootstrappedConversation({
                bootGen,
                currentGen: selectGenRef.current,
                fetchId: resolved.fetchId,
                urlId: readConversationIdFromUrl(),
                activeId: activeSessionIdRef.current,
              })
            ) {
              if (active && !creatingConversationRef.current) setHistoryLoading(false)
              return
            }
            if (!payload) {
              if (shouldShowUnavailableConversation({ source: resolved.source, payload })) {
                applyConversationUnavailable()
                setHistoryLoading(false)
                return
              }
              saveSelectedConversationId(authUser.id, null)
              if (!pendingReplyRef.current) setMessages([])
              setIsNewSession(true)
              setActiveSessionId(null)
              activeSessionIdRef.current = null
              setLiveSessionTitle(LIVE_SESSION_TITLE)
              setHistoryLoading(false)
              return
            }
            const history = mapConversationMessages(payload)
            const modeId = payload.conversation?.mode_id
            if (
              !shouldApplyBootstrappedConversation({
                bootGen,
                currentGen: selectGenRef.current,
                fetchId: resolved.fetchId,
                urlId: readConversationIdFromUrl(),
                activeId: activeSessionIdRef.current,
              })
            ) {
              if (!creatingConversationRef.current) setHistoryLoading(false)
              return
            }
            if (payload.conversation?.origin === 'legacy_timeline') {
              applyLegacyTranscript(payload, resolved.fetchId, authUser.id, { bump: false })
              setHistoryLoading(false)
              return
            }
            rememberSelectedConversation(resolved.fetchId, authUser.id, { bump: false })
            applyLoadedConversationTitle(payload, resolved.fetchId, loadConversationTitles(authUser.id))
            if (!pendingReplyRef.current) {
              setMessages(history)
              setIsNewSession(history.length === 0)
              if (modeId) {
                const mode = getSelectableModeById(modeId)
                setChatMode({ id: mode.id, style: mode.style, mood: mode.mood })
              }
            }
            setHistoryLoading(false)
            return
          }

          // Empty account history → always start a fresh live chat
          clearLiveSessionMeta()
          clearGuestChatDraft()
          if (!pendingReplyRef.current) {
            setMessages([])
            setChatMode(null)
            setPendingModeId(getPreferredModeId(DEFAULT_MODE.id))
            setIsNewSession(true)
            setActiveSessionId(null)
            setLiveSessionTitle(LIVE_SESSION_TITLE)
            sessionRef.current = createSessionState()
          }
          setHistoryLoading(false)

          if (context?.memory_enabled && context?.has_last_session_summary) {
            fetch('/api/chat/returning-opening', { method: 'POST' })
              .then((openingRes) => (openingRes.ok ? openingRes.json() : {}))
              .then((openingPayload) => {
                if (active && openingPayload?.opening) {
                  setReturningOpening(openingPayload.opening)
                }
              })
              .catch(() => {})
          }
          return
        }

        setChatLocalUserId(null)
        track('chat_loaded', { authed: false })
        setUser(null)
        setOnboardingAnswered(isGuestOnboardingAnswered())
        setOnboardingReason(getGuestOnboardingReason())
        const store = guestLocalStore || getDefaultGuestLocalStore()
        const hydrated = await store.hydrate()
        setGuestPersistenceMode(hydrated.mode || 'memory')
        setGuestConversations(hydrated.conversations || [])
        ;(hydrated.conversations || []).forEach((row) => {
          guestRevisionRef.current[row.id] = row.revision
        })
        if (!hydrated.ok || hydrated.mode === 'memory') {
          setGuestStorageError(guestStorageErrorMessage(hydrated.code || 'unavailable'))
        }
        if (hydrated.migratedId) {
          remapGuestMomentConversationIds(getGuestSessionToken(), hydrated.migratedId)
        }
        const urlId = readConversationIdFromUrl()
        const listed = hydrated.conversations || []
        const urlMissing = Boolean(urlId && !listed.some((row) => row.id === urlId))
        if (urlMissing) {
          applyConversationUnavailable()
        } else {
          // Honour an explicit New Chat (selectedId null). Do not reopen the last
          // guest thread on refresh after the live conversation was cleared.
          const pickId = [urlId, hydrated.selectedId].find(
            (id) => id && listed.some((row) => row.id === id),
          )
          const liveBusy = pendingReplyRef.current || sendInflightRef.current || hasUserMessages(messagesRef.current)
          if (liveBusy) {
            if (pickId && pickId === activeSessionIdRef.current) {
              const row = listed.find((item) => item.id === pickId)
              if (row) guestRevisionRef.current[row.id] = row.revision
            }
          } else if (pickId) {
            const row = listed.find((item) => item.id === pickId)
            applyGuestConversationRecord(row, { bump: false })
          } else {
            setConversationUnavailable(false)
            setMessages([])
            setPendingModeId(getPreferredModeId(DEFAULT_MODE.id))
          }
        }
        setHistoryLoading(false)

        fetch('/api/chat/guest-usage')
          .then((usageRes) => (usageRes.ok ? usageRes.json() : null))
          .then((payload) => {
            if (!active || payload?.remaining == null) return
            const remaining = Number(payload.remaining)
            if (Number.isFinite(remaining)) setGuestUsageRemaining(Math.max(0, remaining))
          })
          .catch(() => {})
      } catch {
        if (active) {
          setAuthResolved(true)
          setIsAuthed(false)
          if (hadAuthSession()) {
            setSessionEnded(true)
            setHistoryLoading(false)
            return
          }
          const urlId = readConversationIdFromUrl()
          if (urlId && !hasUserMessages(messagesRef.current) && !pendingReplyRef.current) {
            applyConversationUnavailable()
          } else if (!hasUserMessages(messagesRef.current) && !pendingReplyRef.current) {
            setMessages([])
          }
          setHistoryLoading(false)
        }
      }
    }

    init()
    return () => {
      active = false
    }
  }, [])

  useEffect(() => {
    const runner = createThrottledRunner(() => persistTranscriptNow())
    persistRunnerRef.current = runner
    return () => {
      runner.flush()
      persistRunnerRef.current = null
      streamBatcherRef.current?.cancel()
      streamBatcherRef.current = null
    }
  }, [])

  useEffect(() => {
    const store = guestLocalStore || getDefaultGuestLocalStore()
    if (typeof window !== 'undefined' && process.env.NODE_ENV !== 'production') {
      window.__parleGuestLocalStore = store
    }
    return store.subscribe((event) => {
      if (!event) return
      void store.list().then(setGuestConversations)
      if (!event.remote) return
      if (isAuthedRef.current) return
      if (event.type === 'delete' && event.conversationId === activeSessionIdRef.current) {
        resetToPreChatSync()
        return
      }
      if (event.type === 'clear') {
        resetToPreChatSync()
        return
      }
      if (event.type === 'put' && event.conversationId === activeSessionIdRef.current) {
        if (pendingReplyRef.current || sendInflightRef.current) return
        const localRev = guestRevisionRef.current[event.conversationId]
        if (localRev && event.revision && event.revision <= localRev) return
        void store.get(event.conversationId).then((row) => {
          if (row) applyGuestConversationRecord(row, { bump: false })
        })
      }
    })
  }, [])

  useEffect(() => {
    if (settingsOpen && isAuthed) {
      void inspectGuestImportOffer()
    }
  }, [settingsOpen, isAuthed])

  useEffect(() => {
    if (typeof BroadcastChannel === 'undefined') return undefined
    const channel = new BroadcastChannel('parle.guest.import.v1')
    guestImportChannelRef.current = channel
    channel.onmessage = (event) => {
      const data = event?.data
      if (!data || data.type !== 'done' || !data.result) return
      if (guestImportInflightRef.current) return
      setGuestImportResult(data.result)
      setGuestImportBusy(false)
      setGuestImportOpen(true)
      void refreshServerConversations().catch(() => {})
    }
    return () => {
      channel.close()
      guestImportChannelRef.current = null
    }
  }, [])

  useEffect(() => {
    function persistOnLeave() {
      persistRunnerRef.current?.flush()
      persistTranscriptNow()
    }
    function onVisibility() {
      if (document.visibilityState === 'hidden') persistOnLeave()
    }
    window.addEventListener('pagehide', persistOnLeave)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', persistOnLeave)
      document.removeEventListener('visibilitychange', onVisibility)
    }
  }, [])

  useEffect(() => {
    const onLeave = () => {
      sendSessionEnd()
    }
    window.addEventListener('beforeunload', onLeave)
    return () => {
      window.removeEventListener('beforeunload', onLeave)
    }
  }, [sendSessionEnd])

  const dismissProductPulse = useCallback(() => {
    setProductPulseVisible((visible) => (visible ? false : visible))
  }, [])

  useEffect(() => {
    const msgs = messages || []
    const last = msgs[msgs.length - 1]
    if (
      last?.role === 'assistant'
      && String(last.text || '').trim()
      && !last.ephemeral
      && !thinking
    ) {
      lastAssistantDoneAtRef.current = Date.now()
    }
  }, [messages, thinking])


  const syncFollowFromScroll = useCallback(() => {
    const el = scrollRef.current
    if (!el) return
    followScrollRef.current = isNearBottom(el)
  }, [])

  const scrollToBottomIfFollowing = useCallback((behavior = 'auto') => {
    const el = scrollRef.current
    if (!el || !followScrollRef.current) return
    el.scrollTo({ top: el.scrollHeight, behavior })
  }, [])

  useEffect(() => {
    const el = scrollRef.current
    if (!el) return undefined
    el.addEventListener('scroll', syncFollowFromScroll, { passive: true })
    return () => el.removeEventListener('scroll', syncFollowFromScroll)
  }, [syncFollowFromScroll, historyLoading])

  useEffect(() => {
    if (canvasView !== 'focus') return
    followScrollRef.current = false
    const el = scrollRef.current
    if (el) el.scrollTo({ top: 0 })
  }, [canvasView, focusIndex])

  useEffect(() => {
    if (migrateLegacyArchiveTitles()) {
      setArchivesRevision((n) => n + 1)
    }

    setSidebarSessions(
      buildSidebarSessionList({
        visibleMessages,
        activeSessionId,
        liveSessionTitle,
        isAuthed,
        serverConversations,
        conversationTitles,
        guestConversations,
      }),
    )
  }, [
    messages,
    chatMode,
    visibleMessages,
    isAuthed,
    activeSessionId,
    archivesRevision,
    liveSessionTitle,
    serverConversations,
    conversationTitles,
    guestConversations,
    historyLoading,
  ])

  useEffect(() => {
    if (historyLoading) return
    if (!isAuthed) return
    if (!hasUserMessages(visibleMessages)) return
    if (isViewingArchive(activeSessionId)) return
    if (!isActiveLiveSession(activeSessionId)) return

    saveLiveSessionMeta({
      modeId: chatMode?.id || pendingModeId,
      title: liveSessionTitle,
      titleAutoGenerated: sessionRef.current.titleAutoGenerated,
      titleManuallyRenamed: sessionRef.current.titleManuallyRenamed,
    })
  }, [
    historyLoading,
    visibleMessages,
    activeSessionId,
    chatMode?.id,
    pendingModeId,
    liveSessionTitle,
    isAuthed,
  ])

  async function checkRepeatSentiment(currentMessages) {
    const res = await fetch('/api/chat/repeat-sentiment', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ recentMessages: currentMessages.slice(-6) }),
    })
    if (!res.ok) return
    const data = await res.json()
    if (data?.repeat) {
      sessionRef.current.repeatSentimentDetected = true
    }
  }

  async function maybeAutoTitleSession(currentMessages) {
    const session = sessionRef.current
    if (session.titleAutoGenerated || session.titleManuallyRenamed) return
    if (!isDefaultSessionTitle(liveSessionTitleRef.current)) return

    const userCount = currentMessages.filter((m) => m.role === 'user').length
    const assistantCount = currentMessages.filter((m) => m.role === 'assistant').length
    if (userCount < 1 || assistantCount < 1) return

    session.titleAutoGenerated = true

    try {
      const res = await fetch('/api/chat/session-title', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: currentMessages.slice(0, 6).map((m) => ({
            role: m.role,
            text: m.text,
          })),
        }),
      })
      if (!res.ok) {
        session.titleAutoGenerated = false
        return
      }

      const data = await res.json()
      const title = String(data?.title || '').trim().slice(0, 80)
      if (!title || session.titleManuallyRenamed) {
        session.titleAutoGenerated = false
        return
      }
      if (!isDefaultSessionTitle(liveSessionTitleRef.current)) return

      const nextTitle = uniquifyArchiveTitle(title, session.sessionId)
      setLiveSessionTitle(nextTitle)
      saveLiveSessionMeta({
        title: nextTitle,
        titleAutoGenerated: true,
        titleManuallyRenamed: false,
      })
      const convId = activeSessionIdRef.current
      if (isAuthed && user?.id && convId) {
        saveConversationTitle(user.id, convId, nextTitle)
        setConversationTitles((prev) => ({ ...prev, [convId]: nextTitle }))
        setServerConversations((prev) =>
          (prev || []).map((row) => (row.id === convId ? { ...row, title: nextTitle } : row)),
        )
      }
      track('chat_title_auto', { authed: isAuthed })
    } catch {
      session.titleAutoGenerated = false
    }
  }

  function restoreLiveSessionFromMeta(meta, { history = null } = {}) {
    if (meta?.modeId) {
      const modeId = resolveSelectableModeId(meta.modeId)
      const mode = getSelectableModeById(modeId)
      setChatMode({ id: mode.id, style: mode.style, mood: mode.mood })
      setPendingModeId(mode.id)
      sessionRef.current.startingMode = mode.label
    } else if (history?.length) {
      const preferredId = getPreferredModeId(DEFAULT_MODE.id)
      const mode = getSelectableModeById(preferredId)
      setChatMode({ id: mode.id, style: mode.style, mood: mode.mood })
      setPendingModeId(mode.id)
      sessionRef.current.startingMode = mode.label
    }

    if (meta?.title && !isDefaultSessionTitle(meta.title)) {
      setLiveSessionTitle(meta.title)
      sessionRef.current.titleManuallyRenamed = Boolean(meta.titleManuallyRenamed)
      sessionRef.current.titleAutoGenerated = Boolean(meta.titleAutoGenerated)
    } else if (history?.length) {
      void maybeAutoTitleSession(history)
    }
  }

  function startWithMode(mode, { isSwitch = false } = {}) {
    setChatMode({ id: mode.id, style: mode.style, mood: mode.mood })
    setIsNewSession(false)
    if (!isAuthed) {
      const current = activeSessionIdRef.current
      if (!current || current === CURRENT_SESSION_ID) {
        setActiveSessionId(CURRENT_SESSION_ID)
        activeSessionIdRef.current = CURRENT_SESSION_ID
      }
    }

    if (!sessionRef.current.startingMode) {
      sessionRef.current.startingMode = mode.label
    }

    if (isSwitch) {
      sessionRef.current.modeSwitchCount += 1
      if (mode.id === 'stop_contact') {
        setStopContactPhase('awaiting_unsent')
        sessionRef.current.stopContactMessageCount = 0
      } else {
        setStopContactPhase(null)
      }
      return
    }

    if (mode.id === 'stop_contact') {
      setStopContactPhase('awaiting_unsent')
      sessionRef.current.stopContactMessageCount = 0
    } else {
      setStopContactPhase(null)
    }

    track('entry_started', { style: mode.id })
  }

  function handleModeChange(mode) {
    if (isAuthed) {
      setPreferredModeId(mode.id)
    }
    const chatActive = hasUserMessages(messages || [])
    if (chatActive) {
      startWithMode(mode, { isSwitch: Boolean(chatMode) })
      if (isAuthed) {
        saveLiveSessionMeta({ modeId: mode.id })
      }
      return
    }
    setPendingModeId(mode.id)
  }

  function resolveMode() {
    return chatMode || { id: DEFAULT_MODE.id, ...DEFAULT_MODE }
  }

  function syncBranchTail(messageList, messageIndex) {
    const userMsg = messageList[messageIndex]
    if (!userMsg?.branches?.length) return messageList

    const active = userMsg.activeBranch ?? userMsg.branches.length - 1
    const branches = userMsg.branches.map((branch, index) =>
      index === active
        ? {
            text: userMsg.text,
            tail: messageList.slice(messageIndex + 1).map(cloneMessage),
          }
        : branch,
    )

    const next = [...messageList]
    next[messageIndex] = { ...userMsg, branches }
    return next
  }

  async function completeOnboarding(reason) {
    const pending = pendingReplyRef.current
    pendingReplyRef.current = null

    setOnboardingSheetOpen(false)
    setOnboardingAnswered(true)
    setOnboardingReason(reason || 'skipped')

    if (isAuthed) {
      void fetch('/api/user/onboarding', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reason }),
      }).catch(() => null)
    } else {
      saveGuestOnboarding(reason)
    }

    if (!pending || typeof pending !== 'object') return

    messagesRef.current = pending.nextMessages
    setMessages(pending.nextMessages)

    startSessionLoading(pending.storageKey)
    try {
      track('chat_send', { authed: isAuthed, mode: pending.mode.id })
      await requestAssistantReply({
        ...pending,
      })
    } catch {
      commitMessages(pending.storageKey, (prev) => [
        ...(prev || []),
        createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
      ], { chatModeId: pending.mode.id })
    } finally {
      stopSessionLoading(pending.storageKey)
    }
  }

  async function requestV2AssistantReply({
    userText,
    nextMessages,
    mode,
    dontTextStep,
    images = [],
    isEdit = false,
    editMessageIndex,
    storageKey = getActiveStorageKey(),
    idempotencyKey: requestKey,
  }) {
    const conversationId = await ensureActiveConversationId(mode.id)
    const opGen = sessionOpGenRef.current
    const controller = new AbortController()
    replyAbortRef.current = controller
    const watchdog = armReplyWatchdog(controller)
    const idempotencyKey = requestKey || createMessageId()
    lastSendRef.current = { idempotencyKey, userText, storageKey: conversationId }
    const session = sessionRef.current

    let res
    try {
      res = await postConversationMessage(
        conversationId,
        {
          text: userText,
          modeId: mode.id,
          dontTextStep,
          dontTextMessageCount: session.stopContactMessageCount,
          idempotencyKey,
          messages: toApiHistory(nextMessages.slice(0, -1)),
          images,
        },
        { signal: controller.signal },
      )
    } catch (error) {
      clearReplyWatchdog(watchdog)
      if (error?.name === 'AbortError') {
        if (watchdog.timedOut) {
          commitMessages(
            conversationId,
            (prev) => [...(prev || []), createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true })],
            { chatModeId: mode.id, opGen },
          )
        }
        return false
      }
      throw error
    }

    const contentType = res.headers.get('content-type') || ''
    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      const notice =
        data?.message
        || (res.status === 429
          ? data?.error === 'processing'
            ? 'Still finishing the last reply. Your message is still here.'
            : 'slow down a little.'
          : 'That reply did not come through. Your message is still here — try again.')
      commitMessages(
        conversationId,
        (prev) => [...(prev || []), createSystemNotice(notice)],
        { chatModeId: mode.id, opGen },
      )
      if (isViewingStorageKey(conversationId) && userText) {
        setComposerRestore({ key: Date.now(), text: userText })
      }
      return false
    }

    if (contentType.includes('application/json')) {
      const data = await res.json().catch(() => ({}))
      const replyText = data.reply || ''
      if (!replyText && data.replay) return true
      if (!String(replyText).trim()) {
        commitMessages(
          conversationId,
          (prev) => [...(prev || []), createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true })],
          { chatModeId: mode.id, opGen },
        )
        return false
      }
      const replyMessage = createAssistantMessage(replyText, { modeId: mode.id })
      commitMessages(
        conversationId,
        (prev) => {
          const merged = [...(prev || []), replyMessage]
          return isEdit && typeof editMessageIndex === 'number'
            ? syncBranchTail(merged, editMessageIndex)
            : merged
        },
        { chatModeId: mode.id, opGen },
      )
      session.lastAssistantAt = Date.now()
      lastReplySafetyRef.current = Boolean(data?.safety) || /SOS 1767/.test(replyText)
      if (isViewingStorageKey(conversationId)) {
        setIsNewSession(false)
        pulseWarmth(1, 1600)
        maybeAutoTitleSession([...(nextMessages || []), replyMessage])
        if (user?.id) saveConversationTitle(user.id, conversationId, liveSessionTitleRef.current)
      }
      if (lastReplySafetyRef.current) {
        requestAnimationFrame(() => scrollToBottomIfFollowing('auto'))
      }
      return true
    }

    const assistantAt = Date.now()
    commitMessages(conversationId, (prev) => [
      ...(prev || []),
      createAssistantMessage('', { at: assistantAt, modeId: mode.id }),
    ], { chatModeId: mode.id, opGen, persist: true })

    let finalReply = ''
    const streamMeta = {}
    const applyStreamText = (replyText) => {
      commitMessages(
        conversationId,
        (prev) =>
          patchStreamingAssistantMessage(prev, {
            at: assistantAt,
            text: replyText,
            modeId: mode.id,
            ...(streamMeta.messageId ? { id: streamMeta.messageId } : {}),
          }),
        { chatModeId: mode.id, opGen, persist: false },
      )
      scrollToBottomIfFollowing('auto')
    }
    const batcher = createAnimationFrameBatcher(applyStreamText, {
      raf: (cb) => window.requestAnimationFrame(cb),
      caf: (id) => window.cancelAnimationFrame(id),
    })
    streamBatcherRef.current = batcher
    try {
      finalReply = await consumeChatStream(
        res,
        (replyText, payload) => {
          if (payload?.messageId != null) streamMeta.messageId = String(payload.messageId)
          if (payload?.done) {
            batcher.flush()
            applyStreamText(replyText)
            return
          }
          batcher.schedule(replyText)
        },
        controller.signal,
      )
      batcher.flush()
    } catch (error) {
      batcher.flush()
      if (error?.name === 'AbortError') {
        commitMessages(
          conversationId,
          (prev) => {
            const list = dropStreamingAssistant(prev, assistantAt)
            if (watchdog.timedOut) {
              return [...list, createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true })]
            }
            return list
          },
          { chatModeId: mode.id, opGen, persist: true },
        )
        return false
      }
      commitMessages(
        conversationId,
        (prev) => [
          ...dropStreamingAssistant(prev, assistantAt),
          createSystemNotice(PROVIDER_ERROR_COPY, { retryable: error?.retryable !== false }),
        ],
        { chatModeId: mode.id, opGen, persist: true },
      )
      return false
    } finally {
      clearReplyWatchdog(watchdog)
      batcher.flush()
      batcher.cancel()
      if (streamBatcherRef.current === batcher) streamBatcherRef.current = null
    }

    if (!String(finalReply || '').trim()) {
      commitMessages(
        conversationId,
        (prev) => [
          ...dropStreamingAssistant(prev, assistantAt),
          createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
        ],
        { chatModeId: mode.id, opGen, persist: true },
      )
      return false
    }

    commitMessages(
      conversationId,
      (prev) =>
        patchStreamingAssistantMessage(prev, {
          at: assistantAt,
          text: finalReply,
          modeId: mode.id,
        }),
      { chatModeId: mode.id, opGen, persist: true },
    )
    session.lastAssistantAt = Date.now()
    lastReplySafetyRef.current = /SOS 1767/.test(String(finalReply || ''))
    if (isViewingStorageKey(conversationId)) {
      setIsNewSession(false)
      pulseWarmth(1, 1600)
      maybeAutoTitleSession([...(nextMessages || []), createAssistantMessage(finalReply, { modeId: mode.id })])
      if (user?.id) saveConversationTitle(user.id, conversationId, liveSessionTitleRef.current)
    }
    return true
  }

  async function requestAssistantReply({
    userText,
    nextMessages,
    mode,
    dontTextStep,
    images = [],
    isEdit = false,
    editMessageIndex,
    storageKey = getActiveStorageKey(),
    idempotencyKey,
  }) {
    if (isAuthed) {
      return requestV2AssistantReply({
        userText,
        nextMessages,
        mode,
        dontTextStep,
        images,
        isEdit,
        editMessageIndex,
        storageKey,
        idempotencyKey,
      })
    }
    const session = sessionRef.current
    const endpoint = '/api/chat/guest-send'
    const body = {
      text: userText,
      modeId: mode.id,
      dontTextStep,
      dontTextMessageCount: session.stopContactMessageCount,
      isNewSession: isAuthed && isNewSession && !isEdit,
      sessionId: session.sessionId,
      messages: toApiHistory(nextMessages.slice(0, -1)),
      images,
      ...(isEdit && isAuthed ? { isEdit: true } : {}),
      ...(!isAuthed ? { sessionToken: getGuestSessionToken() } : {}),
      ...(!isAuthed && onboardingReason ? { onboardingReason } : {}),
    }

    const opGen = sessionOpGenRef.current
    const controller = new AbortController()
    replyAbortRef.current = controller
    const watchdog = armReplyWatchdog(controller)

    const stub = process.env.NODE_ENV === 'production' || typeof window === 'undefined'
      ? null
      : window.__PARLE_V2_STUB
    let res
    try {
      res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', ...guestTestHeaders() },
        body: JSON.stringify(stub ? { ...body, testStub: stub } : body),
        signal: controller.signal,
      })
    } catch (error) {
      clearReplyWatchdog(watchdog)
      if (error?.name === 'AbortError') {
        if (watchdog.timedOut) {
          commitMessages(storageKey, (prev) => [
            ...(prev || []),
            createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
          ], { chatModeId: mode.id, opGen })
        }
        return false
      }
      throw error
    }

    if (!canCommitMessages(storageKey, opGen)) return

    if (!isAuthed) {
      const sessionHeader = res.headers.get('X-Parle-Guest-Session')
      if (sessionHeader) setGuestSessionToken(sessionHeader)
      const remaining = parseGuestUsageRemaining(res)
      if (remaining != null) setGuestUsageRemaining(remaining)
    }

    if (!res.ok) {
      const data = await res.json().catch(() => ({}))
      if (!isAuthed) {
        const remaining = parseGuestUsageRemaining(res, data)
        if (remaining != null) setGuestUsageRemaining(remaining)
      }
      if (res.status === 429 || res.status === 400) {
        const isProcessingLock = data?.error === 'processing'
        commitMessages(
          storageKey,
          (prev) => {
            const list = [...(prev || [])]
            if (list.length && list[list.length - 1]?.role === 'user') {
              list.pop()
            }
            if (isProcessingLock) return list
            const notice =
              data?.message ||
              (res.status === 429 ? 'slow down a little.' : 'something went wrong with that message.')
            return [...list, createSystemNotice(notice)]
          },
          { chatModeId: mode.id, opGen },
        )
        if (isViewingStorageKey(storageKey) && userText) {
          setComposerRestore({ key: Date.now(), text: userText })
        }
        return
      }

      commitMessages(storageKey, (prev) => [
        ...(prev || []),
        createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
      ], { chatModeId: mode.id, opGen })
      if (isViewingStorageKey(storageKey) && userText) {
        setComposerRestore({ key: Date.now(), text: userText })
      }
      return
    }

    const contentType = res.headers.get('content-type') || ''
    const assistantAt = Date.now()

    if (contentType.includes('text/event-stream')) {
      commitMessages(storageKey, (prev) => [
        ...(prev || []),
        createAssistantMessage('', { at: assistantAt, modeId: mode.id }),
      ], { chatModeId: mode.id, opGen, persist: true })

      let finalReply = ''
      const streamMeta = {}
      const thinkMs = Number(res.headers.get('X-Parle-Think-Ms'))
      const applyStreamText = (replyText) => {
        commitMessages(
          storageKey,
          (prev) =>
            patchStreamingAssistantMessage(prev, {
              at: assistantAt,
              text: replyText,
              modeId: mode.id,
              ...(streamMeta.messageId ? { id: streamMeta.messageId } : {}),
            }),
          { chatModeId: mode.id, opGen, persist: false },
        )
        scrollToBottomIfFollowing('auto')
        scheduleTranscriptPersist()
      }
      const batcher = createAnimationFrameBatcher(applyStreamText, {
        raf: (cb) => window.requestAnimationFrame(cb),
        caf: (id) => window.cancelAnimationFrame(id),
      })
      streamBatcherRef.current = batcher
      try {
        finalReply = await consumeChatStream(
          res,
          (replyText, payload) => {
            if (payload?.messageId != null) streamMeta.messageId = String(payload.messageId)
            if (payload?.ttfbMs != null) streamMeta.ttfbMs = payload.ttfbMs
            if (payload?.done) {
              batcher.flush()
              applyStreamText(replyText)
              return
            }
            batcher.schedule(replyText)
          },
          controller.signal,
        )
        batcher.flush()
      } catch (error) {
        batcher.flush()
        if (error?.name === 'AbortError') {
          if (!canCommitMessages(storageKey, opGen)) return
          commitMessages(
            storageKey,
            (prev) => {
              const list = dropStreamingAssistant(prev, assistantAt)
              if (watchdog.timedOut) {
                return [...list, createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true })]
              }
              return list
            },
            { chatModeId: mode.id, opGen, persist: true },
          )
          return false
        }
        if (!canCommitMessages(storageKey, opGen)) return
        commitMessages(
          storageKey,
          (prev) => [
            ...dropStreamingAssistant(prev, assistantAt),
            createSystemNotice(PROVIDER_ERROR_COPY, { retryable: error?.retryable !== false }),
          ],
          { chatModeId: mode.id, opGen, persist: true },
        )
        return false
      } finally {
        clearReplyWatchdog(watchdog)
        batcher.flush()
        batcher.cancel()
        if (streamBatcherRef.current === batcher) streamBatcherRef.current = null
      }

      if (!String(finalReply || '').trim()) {
        commitMessages(
          storageKey,
          (prev) => [
            ...dropStreamingAssistant(prev, assistantAt),
            createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
          ],
          { chatModeId: mode.id, opGen, persist: true },
        )
        return false
      }
      const replyMessage = createAssistantMessage(finalReply || '', {
        at: assistantAt,
        modeId: mode.id,
        ...(streamMeta.messageId ? { id: streamMeta.messageId } : {}),
      })
      const withReply = [...nextMessages, replyMessage]
      persistRunnerRef.current?.flush()
      commitMessages(storageKey, (prev) => {
        const mapped = patchStreamingAssistantMessage(prev, {
          at: assistantAt,
          text: finalReply,
          modeId: mode.id,
          ...(streamMeta.messageId ? { id: streamMeta.messageId } : {}),
        })
        return isEdit && typeof editMessageIndex === 'number'
          ? syncBranchTail(mapped, editMessageIndex)
          : mapped
      }, { chatModeId: mode.id, opGen, persist: true })
      scrollToBottomIfFollowing('auto')

      session.lastAssistantAt = Date.now()
      if (isViewingStorageKey(storageKey)) {
        setIsNewSession(false)
        pulseWarmth(1, 1600)
        maybeAutoTitleSession(withReply)
      }
      lastReplySafetyRef.current = /SOS 1767/.test(String(finalReply || ''))
      track('chat_reply', { authed: isAuthed, safety: lastReplySafetyRef.current, edit: isEdit })
      void maybeOfferOutcomeSurvey(withReply, mode.id, isEdit)
      track('chat_perf', {
        authed: isAuthed,
        thinkMs: Number.isFinite(thinkMs) ? thinkMs : undefined,
        ttfbMs: streamMeta.ttfbMs,
      })
    } else {
      const data = await res.json()
      if (!isAuthed && data?.sessionToken) {
        setGuestSessionToken(data.sessionToken)
      }
      if (!String(data?.reply || '').trim()) {
        commitMessages(storageKey, (prev) => [
          ...(prev || []),
          createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
        ], { chatModeId: mode.id, opGen })
        return false
      }
      const replyMessage = createAssistantMessage(data.reply, {
        at: Date.now(),
        modeId: mode.id,
      })
      const withReply = [...nextMessages, replyMessage]
      commitMessages(storageKey, (prev) => {
        const merged = [...(prev || []), replyMessage]
        return isEdit && typeof editMessageIndex === 'number'
          ? syncBranchTail(merged, editMessageIndex)
          : merged
      }, { chatModeId: mode.id, opGen })
      session.lastAssistantAt = Date.now()
      if (isViewingStorageKey(storageKey)) {
        setIsNewSession(false)
        pulseWarmth(1, 1600)
        maybeAutoTitleSession(withReply)
      }
      lastReplySafetyRef.current = Boolean(data?.safety) || /SOS 1767/.test(String(data?.reply || ''))
      track('chat_reply', { authed: isAuthed, safety: lastReplySafetyRef.current, edit: isEdit })
      void maybeOfferOutcomeSurvey(withReply, mode.id, isEdit)
      if (lastReplySafetyRef.current) {
        requestAnimationFrame(() => scrollToBottomIfFollowing('auto'))
      }
    }

    return true
  }

  function switchMessageBranch(messageIndex, newBranchIndex) {
    if (isActiveSessionLoading()) return

    const prior = messages || []
    const target = prior[messageIndex]
    if (!target?.branches?.length) return
    if (newBranchIndex < 0 || newBranchIndex >= target.branches.length) return

    const branches = target.branches.map((branch) => ({
      text: branch.text,
      tail: branch.tail.map(cloneMessage),
    }))

    const currentActive = target.activeBranch ?? branches.length - 1
    const currentTail = prior.slice(messageIndex + 1).map(cloneMessage)
    branches[currentActive] = { text: target.text, tail: currentTail }

    const selected = branches[newBranchIndex]
    const updatedUser = {
      ...target,
      text: selected.text,
      branches,
      activeBranch: newBranchIndex,
    }

    setMessages([...prior.slice(0, messageIndex), updatedUser, ...selected.tail])
  }

  async function regenerateUserMessageReply(messageIndex, userText, { trackEvent = 'chat_edit' } = {}) {
    if (isActiveSessionLoading()) return

    const trimmed = String(userText || '').trim()
    if (!trimmed) return

    const prior = messages || []
    const target = prior[messageIndex]
    if (!target || target.role !== 'user') return
    if (target.text === '[Image attached]') return

    const mode = resolveMode()

    let branches = target.branches
      ? target.branches.map((branch) => ({
          text: branch.text,
          tail: branch.tail.map(cloneMessage),
        }))
      : []

    const activeIdx = target.activeBranch ?? (branches.length ? branches.length - 1 : -1)
    const currentTail = prior.slice(messageIndex + 1).map(cloneMessage)

    if (branches.length === 0) {
      branches.push({ text: target.text, tail: currentTail })
    } else if (activeIdx >= 0) {
      branches[activeIdx] = { text: target.text, tail: currentTail }
    }

    branches.push({ text: trimmed, tail: [] })
    const newActiveBranch = branches.length - 1
    const updatedUser = {
      ...target,
      text: trimmed,
      branches,
      activeBranch: newActiveBranch,
    }

    const truncated = [...prior.slice(0, messageIndex), updatedUser]
    setMessages(truncated)
    const storageKey = getActiveStorageKey()
    startSessionLoading(storageKey)

    await checkRepeatSentiment(truncated)

    let dontTextStep = null
    if (mode.id === 'stop_contact') {
      dontTextStep = 'processing'
    }

    try {
      track(trackEvent, { authed: isAuthed, mode: mode.id })
      await requestAssistantReply({
        userText: trimmed,
        nextMessages: truncated,
        mode,
        dontTextStep,
        isEdit: true,
        editMessageIndex: messageIndex,
        storageKey,
      })
    } catch {
      commitMessages(storageKey, (prev) => [
        ...(prev || []),
        createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
      ], { chatModeId: mode.id })
    } finally {
      stopSessionLoading(storageKey)
    }
  }

  async function editUserMessage(messageIndex, newText) {
    const trimmed = String(newText || '').trim()
    if (!trimmed) return

    const prior = messages || []
    const target = prior[messageIndex]
    if (!target || target.role !== 'user') return
    if (trimmed === target.text) return

    await regenerateUserMessageReply(messageIndex, trimmed, { trackEvent: 'chat_edit' })
  }

  async function resendUserMessage(messageIndex) {
    const prior = messages || []
    const target = prior[messageIndex]
    if (!target || target.role !== 'user') return

    await regenerateUserMessageReply(messageIndex, target.text, { trackEvent: 'chat_resend' })
  }

  const retryFailedReply = useCallback(() => {
    if (sendInflightRef.current || isActiveSessionLoading()) return
    const list = stripFailedTail(messagesRef.current || messages || [])
    const lastUser = [...list].reverse().find((row) => row?.role === 'user')
    if (!lastUser?.text) return
    const mode = resolveMode()
    const storageKey = getActiveStorageKey()
    const prior = lastSendRef.current
    const idempotencyKey =
      prior && prior.userText === lastUser.text && (prior.storageKey === storageKey || prior.storageKey === activeSessionIdRef.current)
        ? prior.idempotencyKey
        : createMessageId()
    lastSendRef.current = { idempotencyKey, userText: lastUser.text, storageKey }
    messagesRef.current = list
    setMessages(list)
    startSessionLoading(storageKey)
    sendInflightRef.current = true
    pendingReplyRef.current = true
    void (async () => {
      try {
        await requestAssistantReply({
          userText: lastUser.text,
          nextMessages: list,
          mode,
          storageKey,
          idempotencyKey,
        })
      } catch (error) {
        if (error?.name === 'AbortError') return
        commitMessages(storageKey, (prev) => [
          ...(prev || []),
          createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
        ], { chatModeId: mode.id })
      } finally {
        pendingReplyRef.current = false
        sendInflightRef.current = false
        stopSessionLoading(storageKey)
      }
    })()
  }, [messages])

  async function send({ text: value, images = [], origin } = {}) {
    if (generationRecovery || generationReadOnly) return false
    if (isAuthed && !v2WritesOn) return false
    if (isLegacyHistoryId(activeSessionIdRef.current)) return false
    const v = String(value || '').trim()
    const imagePayload = Array.isArray(images) ? images.filter(Boolean).slice(0, 2) : []
    if (creatingPromiseRef.current) {
      try {
        await creatingPromiseRef.current
      } catch {
        /* New Chat create failed; send uses whatever session remains */
      }
    }
    if (
      (!v && !imagePayload.length) ||
      isActiveSessionLoading() ||
      (historyLoading && isAuthed) ||
      creatingConversationRef.current
    ) {
      return false
    }
    if (!isAuthed && guestUsageRemaining === 0 && !containsCrisisLanguage(v)) {
      setComposerRestore({ key: Date.now(), text: v })
      return false
    }
    if (sendInflightRef.current) return false
    sendInflightRef.current = true

    let mode = resolveMode()
    let activeStopContactPhase = stopContactPhase
    if (!chatMode) {
      const selectedMode = getSelectableModeById(pendingModeId)
      mode = { id: selectedMode.id, style: selectedMode.style, mood: selectedMode.mood }
      setChatMode(mode)
      if (isAuthed) {
        setPreferredModeId(mode.id)
      }
      if (!isAuthed) {
        const current = activeSessionIdRef.current
        if (!current || current === CURRENT_SESSION_ID) {
          setActiveSessionId(CURRENT_SESSION_ID)
          activeSessionIdRef.current = CURRENT_SESSION_ID
        }
      }
      if (!sessionRef.current.startingMode) {
        sessionRef.current.startingMode = selectedMode.label
      }
      if (mode.id === 'stop_contact') {
        activeStopContactPhase = 'awaiting_unsent'
        setStopContactPhase('awaiting_unsent')
        sessionRef.current.stopContactMessageCount = 0
      } else {
        setStopContactPhase(null)
      }
      track('entry_started', { style: mode.id })
    }

    if (!hasUserMessages(messages || [])) {
      setEntryExiting(true)
      window.setTimeout(() => setEntryExiting(false), 200)
    }

    const now = Date.now()
    const session = sessionRef.current
    const replyGap = session.lastAssistantAt
      ? Math.round((now - session.lastAssistantAt) / 1000)
      : 0
    if (session.lastAssistantAt && replyGap > 60) {
      session.silenceAfterResponseCount += 1
    }

    session.userMessages.push({ length: v.length || 0, sentAt: now, replyGapSeconds: replyGap })
    session.hasUserActivitySinceOpen = true

    if (mode.id === 'stop_contact') {
      session.stopContactMessageCount += 1
    }

    liveClearedRef.current = false
    if (productPulseVisible) setProductPulseVisible(false)
    const displayText = v || (imagePayload.length ? '[Image attached]' : '')
    const nextMessages = [
      ...(messages || []),
      createUserMessage(displayText, now, origin === 'voice' ? { origin: 'voice' } : {}),
    ]
    followScrollRef.current = true
    setMessages(nextMessages)
    messagesRef.current = nextMessages
    if (isAuthed) {
      try {
        await ensureActiveConversationId(mode.id)
      } catch {
        sendInflightRef.current = false
        commitMessages(getActiveStorageKey(), (prev) => [
          ...(prev || []),
          createSystemNotice('Could not start that chat. Your message is still here — try again.'),
        ])
        setComposerRestore({ key: Date.now(), text: v })
        return
      }
    } else {
      await ensureGuestConversationId(mode.id)
    }
    const storageKey = getActiveStorageKey()
    pendingReplyRef.current = true
    persistTranscriptNow({ bumpOrder: true, chatModeId: mode.id })
    requestAnimationFrame(() => scrollToBottomIfFollowing('auto'))

    void checkRepeatSentiment(nextMessages)

    let dontTextStep = null
    if (mode.id === 'stop_contact') {
      if (activeStopContactPhase === 'awaiting_unsent') {
        dontTextStep = 'after_unsent'
        setStopContactPhase('processing')
      } else {
        dontTextStep = 'processing'
      }
    }

    const firstGuestTurn = !hasUserMessages(messages || [])
    const shouldShowOnboardingAfterReply =
      !isAuthed
      && !onboardingAnswered
      && (firstGuestTurn || pendingOnboardingAfterCrisisRef.current)

    startSessionLoading(storageKey)

    if (isViewingArchive(activeSessionId) && isAuthed && !isArchiveDeleted(activeSessionId)) {
      const existing = getChatArchiveById(activeSessionId)
      if (existing) {
        saveChatArchive({
          id: activeSessionId,
          title: existing.title,
          messages: nextMessages
            .filter((m) => m.role === 'user' || m.role === 'assistant')
            .map(cloneMessage),
          chatModeId: mode.id || existing.chatModeId,
          bumpOrder: true,
        })
        setArchivesRevision((n) => n + 1)
      }
    }

    const sendOpGen = sessionOpGenRef.current
    const idempotencyKey = createMessageId()
    lastSendRef.current = { idempotencyKey, userText: v, storageKey }
    pendingReplyRef.current = true
    sendInflightRef.current = true
    lastReplySafetyRef.current = false
    try {
      track('chat_send', { authed: isAuthed, mode: mode.id })
      const sent = await requestAssistantReply({
        userText: v,
        nextMessages,
        mode,
        dontTextStep,
        images: imagePayload,
        storageKey,
        idempotencyKey,
      })
      if (sent === true && lastReplySafetyRef.current) {
        if (shouldShowOnboardingAfterReply) pendingOnboardingAfterCrisisRef.current = true
        requestAnimationFrame(() => scrollToBottomIfFollowing('auto'))
      } else if (sent === true && shouldShowOnboardingAfterReply) {
        pendingOnboardingAfterCrisisRef.current = false
        setOnboardingSheetOpen(true)
        requestAnimationFrame(() => scrollToBottomIfFollowing('auto'))
      }
    } catch (error) {
      if (error?.name === 'AbortError') return
      commitMessages(storageKey, (prev) => [
        ...(prev || []),
        createSystemNotice(PROVIDER_ERROR_COPY, { retryable: true }),
      ], { chatModeId: mode.id, opGen: sendOpGen })
    } finally {
      pendingReplyRef.current = false
      sendInflightRef.current = false
      stopSessionLoading(storageKey)
      stopSessionLoading(getActiveStorageKey())
    }
  }

  async function refreshReturningOpening() {
    if (!isAuthed || !memoryEnabled) {
      setReturningOpening(null)
      return
    }
    try {
      const openingRes = await fetch('/api/chat/returning-opening', { method: 'POST' })
      const openingPayload = openingRes.ok ? await openingRes.json() : {}
      if (openingPayload?.opening) {
        setReturningOpening(openingPayload.opening)
      } else {
        setReturningOpening(null)
      }
    } catch {
      setReturningOpening(null)
    }
  }

  function resetToPreChatSync({ preserveActiveConversation = false } = {}) {
    setVoiceEpoch((n) => n + 1)
    clearGuestChatDraft()
    setMessages([])
    setChatMode(null)
    setPendingModeId(getPreferredModeId(DEFAULT_MODE.id))
    clearLiveSessionMeta()
    setEntryExiting(false)
    setGuestBannerDismissed(false)
    setStopContactPhase(null)
    setIsNewSession(true)
    if (!preserveActiveConversation) {
      setActiveSessionId(null)
    }
    setLiveSessionTitle(LIVE_SESSION_TITLE)
    setReturningOpening(null)
    greetingPickRef.current = false
    setEmptyGreeting('')
    setProductPulseVisible(false)
    sessionRef.current = createSessionState()
  }

  async function maybeOfferOutcomeSurvey(nextMessages, modeId, isEdit) {
    if (isEdit || productPulseVisible || thinking) return
    if (String(composerDraftRef.current || '').trim()) return
    const userMessages = (nextMessages || []).filter((m) => m.role === 'user')
    if (userMessages.length < 2) return
    const lastUser = [...userMessages].reverse()[0]
    if (!surveyEnding.isSurveyConversationEnding(lastUser?.text)) return
    if (wasOutcomeSurveyShownToday()) return
    if (isAuthed) {
      try {
        const statusRes = await fetch('/api/feedback/product', { credentials: 'same-origin' })
        const status = statusRes.ok ? await statusRes.json() : {}
        if (status.askedToday) {
          markOutcomeSurveyShownToday()
          return
        }
      } catch {
        /* still try to show */
      }
    }
    markOutcomeSurveyShownToday()
    await fetch('/api/feedback/product', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({
        action: 'shown',
        session_id: isAuthed ? sessionRef.current.sessionId : getGuestSessionToken(),
        mode_id: modeId,
        is_guest: !isAuthed,
        message_count: userMessages.length,
      }),
    }).catch(() => null)
    setProductPulseVisible(true)
  }

  function discardLiveAndArchives(snapshot) {
    bumpSessionOpGen()
    abortInFlightReply()
    liveClearedRef.current = true
    if (snapshot?.sessionId) {
      removeChatArchive(snapshot.sessionId)
    }
    if (snapshot?.messages?.length) {
      pruneArchivesMatchingMessages(snapshot.messages)
    }
  }

  function captureSessionSnapshot() {
    const session = sessionRef.current
    const currentMessages = (messages || []).filter(
      (m) => m.role === 'user' || m.role === 'assistant',
    )
    return {
      sessionId: session.sessionId,
      ended: session.ended,
      userMessages: session.userMessages,
      startedAt: session.startedAt,
      modeSwitchCount: session.modeSwitchCount,
      startingMode: session.startingMode,
      silenceAfterResponseCount: session.silenceAfterResponseCount,
      repeatSentimentDetected: session.repeatSentimentDetected,
      messages: currentMessages,
      chatModeId: chatMode?.id,
      conversationId: resolvedConversationId(activeSessionIdRef.current),
    }
  }

  async function finalizePreviousSession(snapshot) {
    if (!snapshot) return

    const {
      sessionId,
      ended,
      userMessages,
      startedAt,
      modeSwitchCount,
      startingMode,
      silenceAfterResponseCount,
      repeatSentimentDetected,
      messages: currentMessages,
      chatModeId,
      conversationId,
    } = snapshot

    if (isAuthed && !ended && (userMessages.length || currentMessages.length)) {
      const avgLen = userMessages.length
        ? Math.round(userMessages.reduce((a, m) => a + m.length, 0) / userMessages.length)
        : 0
      const avgGap = userMessages.length
        ? Math.round(userMessages.reduce((a, m) => a + (m.replyGapSeconds || 0), 0) / userMessages.length)
        : 0
      const durationMin = Math.max(1, Math.round((Date.now() - startedAt) / 60000))

      await fetch('/api/chat/session-end', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sessionId,
          conversationId: resolvedConversationId(conversationId),
          message_count: currentMessages.length,
          user_avg_message_length: avgLen,
          avg_reply_gap_seconds: avgGap,
          mode_switches: modeSwitchCount,
          starting_mode: startingMode || getModeLabel(chatModeId),
          final_mode: getModeLabel(chatModeId),
          silence_after_response_count: silenceAfterResponseCount,
          repeat_sentiment_detected: repeatSentimentDetected,
          session_length_minutes: durationMin,
        }),
      }).catch(() => null)
    }

    // Intentionally do not call /api/chat/clear. That endpoint deletes the
    // whole account timeline. Session-end only writes a summary.
  }

  async function clearChat() {
    bumpSessionOpGen()
    abortInFlightReply()
    setConversationUnavailable(false)
    messagesRef.current = []
    liveClearedRef.current = true
    rememberSelectedConversation(null, isAuthed ? user?.id : null)
    resetToPreChatSync()
    setHistoryLoading(false)
    if (!isAuthed) {
      const store = guestLocalStore || getDefaultGuestLocalStore()
      await store.setSelectedId(null)
      setGuestConversations(await store.list())
    }
    setArchivesRevision((n) => n + 1)
    track('chat_deleted', { authed: isAuthed, source: 'new_chat' })
    if (!isAuthed) await refreshReturningOpening()
  }

  async function handleArchiveSession(session, e) {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    if (!isAuthed || !session?.archivable) return
    bumpSessionOpGen()
    abortInFlightReply()
    const archived = await archiveConversationRequest(session.id)
    if (!archived) return
    const listed = await refreshServerConversations()
    await refreshArchivedConversations().catch(() => {})
    if (activeSessionIdRef.current === session.id) {
      const next = listed.find((row) => row.id !== session.id) || listed[0]
      if (next) {
        rememberSelectedConversation(next.id)
        const payload = await getConversation(next.id)
        if (payload) {
          setMessages(mapConversationMessages(payload))
          setIsNewSession(!(payload.messages || []).length)
        }
      } else {
        rememberSelectedConversation(null)
        resetToPreChatSync()
      }
    }
  }

  async function handleRestoreSession(session, e) {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    if (!isAuthed || !session?.id) return
    const restored = await restoreConversationRequest(session.id)
    if (!restored) return
    await refreshServerConversations()
    await refreshArchivedConversations().catch(() => {})
    rememberSelectedConversation(restored.id)
    const payload = await getConversation(restored.id)
    if (payload) {
      setMessages(mapConversationMessages(payload))
      setIsNewSession(!(payload.messages || []).length)
    }
    setMobileSidebarOpen(false)
  }

  function handleDeleteSession(session, e) {
    e?.preventDefault?.()
    e?.stopPropagation?.()
    if (isAuthed || session?.archiveUnavailable) return
    if (!session?.deletable) return

    if (session.id === CURRENT_SESSION_ID) {
      const snapshot = hasUserMessages(messages || []) ? captureSessionSnapshot() : null
      discardLiveAndArchives(snapshot)
      resetToPreChatSync()
      setArchivesRevision((n) => n + 1)
      track('chat_deleted', { authed: isAuthed, source: 'sidebar' })

      void (async () => {
        if (snapshot) {
          await finalizePreviousSession(snapshot)
        }
        await refreshReturningOpening()
      })()
      return
    }

    bumpSessionOpGen()
    abortInFlightReply()
    removeChatArchive(session.id)
    setArchivesRevision((n) => n + 1)

    if (activeSessionId === session.id || activeSessionIdRef.current === session.id) {
      liveClearedRef.current = true
      resetToPreChatSync()
    }

    track('chat_deleted', { authed: isAuthed, source: 'sidebar_archive' })
  }

  function handleRenameSession(session, newTitle) {
    if (!session?.renamable) return false
    const trimmed = String(newTitle || '').trim().slice(0, 80)
    if (!trimmed) return false

    if (session.id === CURRENT_SESSION_ID || (!isAuthed && session.id === activeSessionIdRef.current)) {
      sessionRef.current.titleManuallyRenamed = true
      sessionRef.current.titleAutoGenerated = false
      setLiveSessionTitle(trimmed)
      if (!isAuthed && session.id && session.id !== CURRENT_SESSION_ID) {
        const store = guestLocalStore || getDefaultGuestLocalStore()
        void store.put(
          { id: session.id, title: trimmed, messages: messagesRef.current || [] },
          { expectedRevision: guestRevisionRef.current[session.id] },
        ).then((result) => {
          if (result.ok) guestRevisionRef.current[session.id] = result.revision
        })
      } else {
        saveLiveSessionMeta({
          title: trimmed,
          titleManuallyRenamed: true,
          titleAutoGenerated: false,
        })
      }
      return true
    }

    if (!isAuthed) {
      const store = guestLocalStore || getDefaultGuestLocalStore()
      void store.get(session.id).then((row) => {
        if (!row) return
        return store.put(
          { ...row, title: trimmed },
          { expectedRevision: row.revision },
        )
      }).then((result) => {
        if (result?.ok) {
          guestRevisionRef.current[session.id] = result.revision
          void store.list().then(setGuestConversations)
        }
      })
      return true
    }

    const ok = renameChatArchive(session.id, trimmed)
    if (ok) setArchivesRevision((n) => n + 1)
    return ok
  }

  function persistSessionBeforeSwitch(targetSessionId) {
    if (targetSessionId === activeSessionId) return null
    if (!isAuthed) return null
    if (liveClearedRef.current) return null

    const currentMessages = (messages || []).filter(
      (m) => m.role === 'user' || m.role === 'assistant',
    )
    if (!hasUserMessages(currentMessages)) return null

    if (shouldArchiveLiveChat(activeSessionId, currentMessages)) {
      const archiveId = sessionRef.current.sessionId
      if (isArchiveDeleted(archiveId)) return null
      saveChatArchive({
        id: archiveId,
        title: uniquifyArchiveTitle(
          liveSessionTitle.trim() || LIVE_SESSION_TITLE,
          archiveId,
        ),
        messages: currentMessages.map(cloneMessage),
        chatModeId: chatMode?.id,
        bumpOrder: sessionRef.current.hasUserActivitySinceOpen,
      })
      const snapshot = captureSessionSnapshot()
      clearLiveSessionMeta()
      return { type: 'live', snapshot }
    }

    if (isViewingArchive(activeSessionId)) {
      if (isArchiveDeleted(activeSessionId)) return null
      const existing = getChatArchiveById(activeSessionId)
      if (existing) {
        saveChatArchive({
          id: activeSessionId,
          title: existing.title,
          messages: currentMessages.map(cloneMessage),
          chatModeId: chatMode?.id || existing.chatModeId,
          bumpOrder: false,
        })
        return { type: 'archive' }
      }
    }

    return null
  }

  async function handleSelectLegacyHistory() {
    const wrap = legacyHistory?.conversation
    if (!wrap?.id) return
    bumpSessionOpGen()
    abortInFlightReply()
    const mySelect = (selectGenRef.current += 1)
    const payload = await getConversation(wrap.id)
    if (mySelect !== selectGenRef.current) return
    if (!payload) return
    applyLegacyTranscript(payload, wrap.id, user?.id)
    sessionRef.current = createSessionState()
  }

  async function loadMoreLegacyHistory() {
    const wrap = legacyHistory?.conversation
    if (!wrap?.id || !legacyHasMore || legacyLoadingMore) return
    setLegacyLoadingMore(true)
    try {
      const payload = await getConversation(wrap.id, {
        cursor: legacyCursor,
        version: legacyVersion,
      })
      if (!payload) return
      if (payload.stale) {
        applyLegacyTranscript(payload, wrap.id, user?.id, { bump: false })
        return
      }
      setMessages((prev) => mergeLegacyPages(prev, mapConversationMessages(payload)))
      setLegacyCursor(payload.nextCursor || null)
      setLegacyHasMore(Boolean(payload.hasMore))
      setLegacyVersion(payload.timelineVersion || legacyVersion)
      setLegacyStale(false)
    } finally {
      setLegacyLoadingMore(false)
    }
  }

  async function handleSelectSession(session) {
    if (!session?.loadable) return
    if (session.id === activeSessionIdRef.current) return

    bumpSessionOpGen()
    abortInFlightReply()
    const mySelect = (selectGenRef.current += 1)

    if (isAuthed) {
      const payload = await getConversation(session.id)
      if (mySelect !== selectGenRef.current) return
      if (!payload) return
      if (payload.conversation?.origin === 'legacy_timeline') {
        applyLegacyTranscript(payload, session.id, user?.id)
        sessionRef.current = createSessionState()
        return
      }
      rememberSelectedConversation(session.id)
      applyLoadedConversationTitle(payload, session.id)
      setMessages(mapConversationMessages(payload))
      setIncompleteStream(payload.incompleteStream || null)
      applyGenerationState(payload)
      setIsNewSession(!(payload.messages || []).length)
      setChatMode(
        payload.conversation?.mode_id
          ? getSelectableModeById(payload.conversation.mode_id)
          : chatMode,
      )
      setStopContactPhase(null)
      setLegacyHasMore(false)
      setLegacyCursor(null)
      sessionRef.current = createSessionState()
      return
    }

    await persistGuestTranscript()
    if (mySelect !== selectGenRef.current) return
    const store = guestLocalStore || getDefaultGuestLocalStore()
    const row = await store.get(session.id)
    if (mySelect !== selectGenRef.current) return
    if (!row) {
      setGuestConversations(await store.list())
      return
    }
    liveClearedRef.current = false
    applyGuestConversationRecord(row)
    setGuestBannerDismissed(false)
    setStopContactPhase(null)
    sessionRef.current = createSessionState()
  }

  const hasLiveUserMessages = hasUserMessages(visibleMessages)
  const isLiveSession = isActiveLiveSession(activeSessionId) && !isViewingArchive(activeSessionId)
  const resolvedActiveSessionId =
    activeSessionId ??
    (hasLiveUserMessages && isLiveSession ? CURRENT_SESSION_ID : null)
  const viewingLegacy = isLegacyHistoryId(activeSessionId)
  const generationBlocked = generationRecovery || generationReadOnly
  const chatActive = hasLiveUserMessages || thinking || viewingLegacy || generationBlocked || conversationUnavailable
  const guestDailyCapReached = !isAuthed && guestUsageRemaining === 0
  const inputDisabled =
    thinking
    || historyLoading
    || !authResolved
    || sessionEnded
    || viewingLegacy
    || generationBlocked
    || (isAuthed && !v2WritesOn)
  const chatSurfaceReady = authResolved && !historyLoading && !sessionEnded
  const showEmptyUI = chatSurfaceReady && !conversationUnavailable && !viewingLegacy && !generationBlocked && (entryExiting || (!hasLiveUserMessages && !thinking))
  const exchanges = useMemo(() => pairExchanges(messages), [messages])
  const conversationIdForMoments = isAuthed
    ? activeSessionId
    : (activeSessionId && activeSessionId !== CURRENT_SESSION_ID
      ? activeSessionId
      : getGuestSessionToken())
  const modeActions = modeInteractionActions(chatMode?.id || pendingModeId)
  const userMessageCount = visibleMessages.filter((m) => m.role === 'user').length
  const showUsageHint =
    !isAuthed &&
    guestUsageRemaining != null &&
    guestUsageRemaining > 0 &&
    guestUsageRemaining <= 5
  const showGuestBanner =
    !isAuthed &&
    !guestBannerDismissed &&
    userMessageCount >= 10 &&
    chatActive &&
    !showUsageHint &&
    !guestDailyCapReached
  const showStopContactLabel = chatMode?.id === 'stop_contact' && chatActive
  const lastVisibleMessage = visibleMessages[visibleMessages.length - 1]
  const showTypingIndicator =
    thinking &&
    (!lastVisibleMessage ||
      lastVisibleMessage.role === 'user' ||
      (lastVisibleMessage.role === 'assistant' && !String(lastVisibleMessage.text || '').trim()))

  const sendRef = useRef(send)
  sendRef.current = send
  const onSendStable = useCallback((payload) => sendRef.current(payload), [])
  const modeChangeRef = useRef(handleModeChange)
  modeChangeRef.current = handleModeChange
  const onModeChangeStable = useCallback((mode) => modeChangeRef.current(mode), [])

  useEffect(() => {
    setCanvasView(loadViewPreference())
  }, [])

  useEffect(() => {
    if (exchanges.length) setFocusIndex(exchanges.length - 1)
  }, [exchanges.length])

  function handleCanvasView(next) {
    setCanvasView(next)
    saveViewPreference(next)
    if (next === 'focus') {
      sidebarBeforeFocusRef.current = sidebarCollapsed
      setSidebarCollapsed(true)
    } else if (!sidebarBeforeFocusRef.current) {
      setSidebarCollapsed(false)
    }
    if (!isAuthedRef.current) {
      void persistGuestTranscript({ chatModeId: chatModeRef.current?.id, canvasView: next })
    }
  }

  async function handleClearAllGuestConversations() {
    const store = guestLocalStore || getDefaultGuestLocalStore()
    const result = await store.clearAll()
    if (!result.ok) {
      setGuestStorageError(guestStorageErrorMessage(result.code))
      return
    }
    guestRevisionRef.current = {}
    setGuestConversations([])
    liveClearedRef.current = true
    resetToPreChatSync()
    persistConversationUrl(null)
    clearGuestChatDraft()
  }

  function handlePreference(action) {
    if (!action?.prompt || inputDisabled) return
    onSendStable({ text: action.prompt, origin: 'typed' })
  }

  const onThreadSelectIdsChange = useCallback((ids) => {
    setThreadSelectIds(Array.isArray(ids) ? ids.map((id) => String(id)) : [])
  }, [])

  const jumpToMessage = useCallback((target) => {
    const id = target?.id != null && target.id !== '' ? String(target.id) : ''
    const index = Number(target?.index)
    setCanvasView('chat')
    saveViewPreference('chat')
    setHighlightId(id || null)
    window.setTimeout(() => {
      const el = id
        ? document.querySelector(`[data-message-id="${id.replace(/"/g, '')}"]`)
        : document.querySelectorAll('.parle-chat-msg')[index]
      el?.scrollIntoView({ behavior: 'smooth', block: 'center' })
    }, 40)
    window.setTimeout(() => setHighlightId(null), 2400)
  }, [])

  useEffect(() => {
    if (!pendingDelete) {
      setDeleteMomentsCount(0)
      return undefined
    }
    if (!isAuthed) {
      const key = pendingDelete.id === CURRENT_SESSION_ID
        ? (activeSessionIdRef.current && activeSessionIdRef.current !== CURRENT_SESSION_ID
          ? activeSessionIdRef.current
          : getGuestSessionToken())
        : pendingDelete.id
      setDeleteMomentsCount(countGuestMomentsForConversation(key))
      return undefined
    }
    if (!pendingDelete.id || pendingDelete.id === CURRENT_SESSION_ID) {
      setDeleteMomentsCount(0)
      return undefined
    }
    let cancelled = false
    fetch(`/api/moments/count?conversationId=${encodeURIComponent(pendingDelete.id)}`)
      .then((res) => (res.ok ? res.json() : { count: 0 }))
      .then((data) => {
        if (!cancelled) setDeleteMomentsCount(Number(data?.count) || 0)
      })
      .catch(() => {
        if (!cancelled) setDeleteMomentsCount(0)
      })
    return () => {
      cancelled = true
    }
  }, [pendingDelete, isAuthed])

  const pendingDeleteMeta = useMemo(() => {
    if (!pendingDelete) return ''
    const live = pendingDelete.id === CURRENT_SESSION_ID || pendingDelete.id === resolvedActiveSessionId
    const count = live
      ? (messages || []).filter((msg) => msg.role === 'user' || msg.role === 'assistant').length
      : Number(pendingDelete.messageCount) || 0
    const stamp = pendingDelete.updatedAt || pendingDelete.lastMessageAt || pendingDelete.at
    const parts = []
    if (stamp) {
      const date = new Date(Number(stamp) || stamp)
      if (!Number.isNaN(date.getTime())) {
        parts.push(date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' }))
      }
    }
    if (count) parts.push(`${count} ${count === 1 ? 'message' : 'messages'}`)
    return parts.join(' · ')
  }, [pendingDelete, resolvedActiveSessionId, messages])

  async function confirmDeleteConversation(keepMoments) {
    const session = pendingDelete
    if (!session) return { ok: false, error: 'Nothing to delete.' }
    try {
      if (isAuthed && session.id && session.id !== CURRENT_SESSION_ID) {
        const res = await fetch(`/api/conversations/${session.id}`, {
          method: 'PATCH',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ status: 'deleted', keepMoments }),
        })
        if (!res?.ok) {
          return { ok: false, error: 'Could not delete this conversation. Try again.' }
        }
        await refreshServerConversations?.()
        if (activeSessionId === session.id) clearChat()
        setPendingDelete(null)
        return { ok: true }
      }
      const momentKey = session.id === CURRENT_SESSION_ID
        ? (activeSessionIdRef.current && activeSessionIdRef.current !== CURRENT_SESSION_ID
          ? activeSessionIdRef.current
          : getGuestSessionToken())
        : session.id
      applyGuestConversationDelete(momentKey, keepMoments)
      const store = guestLocalStore || getDefaultGuestLocalStore()
      const removed = await store.remove(momentKey)
      if (!removed.ok) {
        return { ok: false, error: guestStorageErrorMessage(removed.code) }
      }
      setGuestConversations(await store.list())
      if (activeSessionIdRef.current === momentKey || session.id === CURRENT_SESSION_ID) {
        liveClearedRef.current = true
        resetToPreChatSync()
        persistConversationUrl(null)
      }
      setPendingDelete(null)
      return { ok: true }
    } catch {
      return { ok: false, error: 'Could not delete this conversation. Try again.' }
    }
  }

  let lastUserIndex = -1
  let lastAssistantIndex = -1
  for (let i = 0; i < (messages || []).length; i += 1) {
    if (messages[i]?.role === 'user') lastUserIndex = i
    if (messages[i]?.role === 'assistant' && String(messages[i].text || '').trim()) {
      lastAssistantIndex = i
    }
  }

  return (
    <ChatSessionProviders
      restore={composerRestore}
      onOccupied={dismissProductPulse}
      draftRef={composerDraftRef}
      voiceDisabled={inputDisabled}
      conversationKey={`${voiceConversationKey(activeSessionId)}:${voiceEpoch}`}
    >
    <VoiceLayoutShell
      busy={historyLoading}
      className={cn(
        'parle-chat-layout',
        sidebarCollapsed && 'parle-chat-layout--sidebar-collapsed',
        showEmptyUI && 'parle-chat-layout--empty',
        'parle-chat-layout--voice',
        'parle-chat-layout--canvas',
      )}
    >
      <ParleChatSidebar
        isAuthed={isAuthed}
        authResolved={authResolved}
        sessionEnded={sessionEnded}
        user={user}
        sessions={sidebarSessions}
        activeSessionId={resolvedActiveSessionId}
        mobileOpen={mobileSidebarOpen}
        onCloseMobile={() => setMobileSidebarOpen(false)}
        onToggleCollapse={toggleSidebarCollapsed}
        onNewChat={clearChat}
        onSelectSession={handleSelectSession}
        onDeleteSession={(session, event) => {
          event?.preventDefault?.()
          event?.stopPropagation?.()
          setPendingDelete(session)
        }}
        onArchiveSession={handleArchiveSession}
        onRestoreSession={handleRestoreSession}
        archivedSessions={(archivedConversations || []).map((row) => ({
          id: row.id,
          title: conversationTitles?.[row.id] || row.title || LIVE_SESSION_TITLE,
        }))}
        legacyHistory={legacyHistory}
        onSelectLegacyHistory={handleSelectLegacyHistory}
        onRenameSession={handleRenameSession}
        onOpenSettings={() => setSettingsOpen(true)}
      />

      <ParleSettingsPopup
        open={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        isAuthed={isAuthed}
        guestImportAvailable={
          isAuthed && (guestImportOffer.conversations.length > 0 || guestImportOffer.moments.length > 0)
        }
        guestConversationCount={guestImportOffer.conversations.length}
        onImportGuestConversations={() => {
          setSettingsOpen(false)
          void openGuestImportDialog({ auto: false, userId: user?.id })
        }}
      />
      <GuestImportConsentDialog
        open={guestImportOpen}
        conversationCount={guestImportOffer.conversations.length}
        momentCount={guestImportOffer.moments.length}
        busy={guestImportBusy}
        error={guestImportError}
        result={guestImportResult}
        onImport={() => { void confirmGuestImport() }}
        onDefer={deferGuestImport}
        onClose={() => {
          if (guestImportResult?.ok) {
            setGuestImportOpen(false)
            setGuestImportResult(null)
            return
          }
          deferGuestImport()
        }}
      />

      <div className="parle-chat-main">
        {chatSurfaceReady && !showEmptyUI ? null : (
          <ParleChatMobileToolbar onOpenHistory={() => setMobileSidebarOpen(true)} />
        )}
        {sidebarCollapsed ? (
          <ParleChatSidebarExpandButton onClick={expandSidebar} />
        ) : null}
        {chatSurfaceReady && !showEmptyUI ? (
          <CanvasHeader
            title={liveSessionTitle}
            view={canvasView}
            onViewChange={handleCanvasView}
            onOpenSidebar={() => {
              if (sidebarCollapsed) expandSidebar()
              else setMobileSidebarOpen(true)
            }}
            showSidebarToggle={sidebarCollapsed || true}
            onOpenExplore={() => setExploreOpen((open) => !open)}
            onOpenOptions={() => setHeaderMenuOpen((open) => !open)}
          />
        ) : null}
        {headerMenuOpen && !showEmptyUI ? (
          <div className="parle-canvas-header-menu">
            <button type="button" onClick={() => { setHeaderMenuOpen(false); setPendingDelete({ id: resolvedActiveSessionId, deletable: true, title: liveSessionTitle, updatedAt: Date.now() }) }}>
              Delete conversation
            </button>
          </div>
        ) : null}
        <div className={cn('parle-canvas-stage', exploreOpen && !showEmptyUI && 'has-explore')}>
        <div ref={scrollRef} className="parle-chat-main__scroll">
          <div className="parle-chat-main__scroll-inner">
          {sessionEnded ? (
            <div className="parle-chat-history-banner" role="status" aria-live="polite" data-testid="session-ended">
              <p className="parle-chat-history-banner__label">Session ended</p>
              <p className="parle-chat-history-banner__text">
                Your session ended. Sign in again to open this account. Guest chat is a separate space and is not mixed with your saved conversations.
              </p>
              <div className="parle-chat-history-banner__actions">
                <Link href="/login?next=/chat" className="parle-chat-history-banner__btn parle-chat-history-banner__btn--primary">
                  Sign in
                </Link>
              </div>
            </div>
          ) : !authResolved || historyLoading ? (
            <div className="parle-route-shell parle-route-shell--inline" data-parle-nav-feedback="true" role="status" aria-live="polite" aria-busy="true">
              <p className="parle-route-shell__brand">parlé</p>
              <p className="parle-route-shell__copy">Opening chat…</p>
            </div>
          ) : !hasLiveUserMessages && returningOpening ? (
            <div className="parle-chat__messages">
              <Bubble
                msg={{
                  role: 'assistant',
                  text: returningOpening,
                  at: Date.now(),
                  modeId: 'emotional',
                }}
                isAuthed={isAuthed}
              />
            </div>
          ) : chatActive ? (
            <div className="parle-chat__messages">
              {conversationUnavailable ? (
                <motion.div
                  className="parle-chat-history-banner"
                  role="status"
                  aria-live="polite"
                  data-testid="conversation-unavailable"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: 'easeOut' }}
                >
                  <p className="parle-chat-history-banner__label">Conversation unavailable</p>
                  <p className="parle-chat-history-banner__text">
                    This chat is no longer available. It may have been deleted, or the link is not valid for this account.
                  </p>
                  <div className="parle-chat-history-banner__actions">
                    <button
                      type="button"
                      className="parle-chat-history-banner__btn parle-chat-history-banner__btn--primary"
                      onClick={() => clearChat()}
                    >
                      Start a new chat
                    </button>
                  </div>
                </motion.div>
              ) : null}
              {generationBlocked && !viewingLegacy ? (
                <motion.div
                  className="parle-chat-history-banner"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: 'easeOut' }}
                >
                  <p className="parle-chat-history-banner__label">Read-only for now</p>
                  <p className="parle-chat-history-banner__text">
                    Replies are temporarily unavailable. Your earlier conversations and saved chats are still here.
                  </p>
                  {incompleteStream ? (
                    <p className="parle-chat-history-banner__text" style={{ marginTop: '0.4rem' }}>
                      The last reply did not finish. Existing messages were kept.
                      {incompleteStream.retryable ? ' You can retry when replies return.' : ' Retry is unavailable until replies return.'}
                    </p>
                  ) : null}
                </motion.div>
              ) : null}
              {viewingLegacy ? (
                <motion.div
                  className="parle-chat-history-banner"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.28, ease: 'easeOut' }}
                >
                  <p className="parle-chat-history-banner__label">Read-only history</p>
                  <p className="parle-chat-history-banner__text">
                    {legacyHistory?.migration?.incomplete
                      ? 'This is your previous account history. It is still being saved, so some older messages may be missing. New chats stay separate.'
                      : legacyHistory?.migration?.pendingQuiesce
                        ? 'This is your previous account history, kept in the order it was saved. Additional older messages may still arrive. New chats stay separate.'
                        : 'This is your previous account history, kept in the order it was saved. It is not one original chat. New chats stay separate.'}
                  </p>
                  {legacyStale ? (
                    <p className="parle-chat-history-banner__text" style={{ marginTop: '0.4rem' }}>
                      Saved history was updated. The list was refreshed from the start.
                    </p>
                  ) : null}
                  <div className="parle-chat-history-banner__actions">
                    <button
                      type="button"
                      className="parle-chat-history-banner__btn parle-chat-history-banner__btn--primary"
                      onClick={() => clearChat()}
                    >
                      New Chat
                    </button>
                  </div>
                </motion.div>
              ) : null}
              {viewingLegacy && !(messages || []).length ? (
                <p className="parle-chat-history-empty">
                  {legacyHistory?.migration?.incomplete
                    ? 'No saved history is available yet.'
                    : 'No saved history messages were found for this account.'}
                </p>
              ) : null}
              {canvasView === 'focus' ? (
                <CanvasFocus
                  exchange={exchanges[Math.min(focusIndex, Math.max(exchanges.length - 1, 0))]}
                  index={Math.min(focusIndex, Math.max(exchanges.length - 1, 0))}
                  total={exchanges.length || 1}
                  onPrev={() => setFocusIndex((value) => Math.max(0, value - 1))}
                  onNext={() => setFocusIndex((value) => Math.min(exchanges.length - 1, value + 1))}
                  onJumpLatest={() => setFocusIndex(Math.max(0, exchanges.length - 1))}
                  streaming={thinking}
                  renderUser={(exchange, presentation) =>
                    exchange?.user ? (
                      <Bubble
                        msg={exchange.user}
                        messageIndex={exchange.userIndex}
                        thinking={thinking}
                        isAuthed={isAuthed}
                        conversationId={conversationIdForMoments}
                        presentation={presentation}
                        selected={threadSelectIds.includes(String(exchange.user.id))}
                        highlighted={highlightId === String(exchange.user.id)}
                        onEditUserMessage={viewingLegacy || generationBlocked ? undefined : editUserMessage}
                        onResendUserMessage={viewingLegacy || generationBlocked ? undefined : resendUserMessage}
                        onBranchChange={viewingLegacy || generationBlocked ? undefined : switchMessageBranch}
                      />
                    ) : null
                  }
                  renderAssistant={(exchange, presentation) =>
                    exchange?.assistant ? (
                      <Bubble
                        msg={exchange.assistant}
                        messageIndex={exchange.assistantIndex}
                        thinking={thinking}
                        isAuthed={isAuthed}
                        conversationId={conversationIdForMoments}
                        incomplete={thinking && Math.min(focusIndex, Math.max(exchanges.length - 1, 0)) === Math.max(exchanges.length - 1, 0)}
                        presentation={presentation}
                        selected={threadSelectIds.includes(String(exchange.assistant.id))}
                        highlighted={highlightId === String(exchange.assistant.id)}
                        onPreference={handlePreference}
                        onRetryFailedReply={retryFailedReply}
                      />
                    ) : thinking ? (
                      <TypingIndicator />
                    ) : null
                  }
                />
              ) : (
              (messages || []).map((m, i) => {
                if (m.role !== 'user' && m.role !== 'assistant' && m.role !== 'system') {
                  return null
                }
                if (
                  m.role === 'assistant' &&
                  showTypingIndicator &&
                  !String(m.text || '').trim()
                ) {
                  return null
                }
                return (
                  <Bubble
                    key={m.id || `${m.role}-${i}`}
                    msg={m}
                    messageIndex={i}
                    thinking={thinking}
                    isAuthed={isAuthed}
                    conversationId={conversationIdForMoments}
                    incomplete={thinking && i === lastAssistantIndex}
                    compactActions={i !== lastUserIndex && i !== lastAssistantIndex}
                    presentation="chat"
                    selected={threadSelectIds.includes(String(m.id))}
                    highlighted={highlightId === String(m.id)}
                    onEditUserMessage={viewingLegacy || generationBlocked ? undefined : editUserMessage}
                    onResendUserMessage={viewingLegacy || generationBlocked ? undefined : resendUserMessage}
                    onBranchChange={viewingLegacy || generationBlocked ? undefined : switchMessageBranch}
                    onPreference={handlePreference}
                    onRetryFailedReply={retryFailedReply}
                  />
                )
              })
              )}
              {canvasView !== 'focus' && showTypingIndicator ? <TypingIndicator /> : null}
              {canvasView === 'focus' && lastVisibleMessage?.role === 'system' && lastVisibleMessage.retryable ? (
                <p className="parle-chat-system-notice" role="status">
                  <span>{lastVisibleMessage.text}</span>
                  <button type="button" className="parle-chat-retry" onClick={retryFailedReply}>
                    Retry
                  </button>
                </p>
              ) : null}
              {viewingLegacy && legacyHasMore ? (
                <div className="parle-chat-history-banner__actions" style={{ justifyContent: 'center' }}>
                  <button
                    type="button"
                    className="parle-chat-history-banner__btn"
                    onClick={loadMoreLegacyHistory}
                    disabled={legacyLoadingMore}
                  >
                    {legacyLoadingMore ? 'Loading…' : 'Load more history'}
                  </button>
                </div>
              ) : null}
              {viewingLegacy && !legacyHasMore && (messages || []).length > 0 ? (
                <p className="parle-chat-history-empty">
                  {legacyHistory?.migration?.incomplete || legacyHistory?.migration?.pendingQuiesce
                    ? 'End of currently saved history. Migration is not fully settled yet.'
                    : 'End of saved history.'}
                </p>
              ) : null}
            </div>
          ) : null}

          </div>
        </div>
        <CanvasExplore
          open={exploreOpen && !showEmptyUI}
          onClose={() => {
            setExploreOpen(false)
            setThreadSelectIds([])
          }}
          messages={messages}
          conversationKey={String(resolvedActiveSessionId || 'live')}
          selectedIds={threadSelectIds}
          onSelectedIdsChange={onThreadSelectIdsChange}
          onJump={jumpToMessage}
        />
        </div>

        {showEmptyUI && (
          <div className="parle-chat-empty-state">
            <VoiceEmptyHeading
              greeting={emptyGreeting || 'How are you doing?'}
              exiting={entryExiting}
            />

            <div className="parle-chat-empty-state__input parle-chat-empty-state__input--center">
              {guestDailyCapReached ? <GuestLimitBlock /> : null}
              {generationBlocked ? null : (
                <VoiceHomeStage
                  disabled={inputDisabled || thinking}
                  onSend={onSendStable}
                  modeControl={
                    <ModeSelect
                      modeId={chatMode?.id || pendingModeId}
                      onModeChange={onModeChangeStable}
                      disabled={inputDisabled}
                      variant="compact"
                    />
                  }
                />
              )}
            </div>
          </div>
        )}

        <div className="parle-chat-main__bottom-fixed">
          {authResolved && !isAuthed && <GuestConsentBanner visible />}
          <div className="parle-chat-main__bottom-inner">
            <OnboardingSheet
              open={onboardingSheetOpen}
              docked
              onSelect={completeOnboarding}
              onSkip={() => completeOnboarding('skipped')}
            />
            <ProductPulseCard
              visible={productPulseVisible && !showEmptyUI && !viewingLegacy}
              sessionId={
                isAuthed
                  ? sessionRef.current.sessionId
                  : getGuestSessionToken()
              }
              messageCount={userMessageCount}
              modeId={chatMode?.id || pendingModeId}
              isGuest={!isAuthed}
              onDismiss={() => setProductPulseVisible(false)}
            />
            {isAuthed && !v2WritesOn ? (
              <div className="parle-chat__composer-notice">
                <div className="parle-chat__composer-notice-bar">
                  <p className="parle-chat__composer-notice-text">
                    {historySaveFrozen
                      ? 'Chat is briefly unavailable while we save your history. Your draft is still here.'
                      : 'New messages cannot be saved right now. Your draft is still here.'}
                  </p>
                </div>
              </div>
            ) : null}
            {guestStorageError ? (
              <div className="parle-chat__composer-notice" role="status">
                <div className="parle-chat__composer-notice-bar">
                  <p className="parle-chat__composer-notice-text">{guestStorageError}</p>
                </div>
              </div>
            ) : null}
            {!showEmptyUI && showGuestBanner && (
              <div className="parle-chat__composer-notice">
                <div className="parle-chat__composer-notice-bar">
                  <p className="parle-chat__composer-notice-text">
                    Guest history stays in this browser. Messages are still processed to generate replies. Create a free account to keep chats across devices.
                  </p>
                  <Link href="/register" className="parle-chat__composer-notice-action">
                    Save
                  </Link>
                  <button
                    type="button"
                    onClick={() => setGuestBannerDismissed(true)}
                    className="parle-chat__composer-notice-close"
                    aria-label="Dismiss"
                  >
                    <X size={16} strokeWidth={1.8} />
                  </button>
                </div>
              </div>
            )}

            {!guestDailyCapReached && showUsageHint && (
              <GuestUsageHint remaining={guestUsageRemaining} />
            )}

            {!showEmptyUI && showStopContactLabel && (
              <div className="parle-unsent">
                <p className="mb-2 text-center text-[10px] text-muted-foreground">
                  Say it here instead. This stays in parlé and is never sent to anyone else.
                </p>
              </div>
            )}
            {!showEmptyUI && modeActions.length ? (
              <div className="parle-mode-rail">
                {modeActions.map((action) => (
                  <button key={action.id} type="button" disabled={inputDisabled} onClick={() => handlePreference(action)}>
                    {action.label}
                  </button>
                ))}
              </div>
            ) : null}

            <div className="parle-chat-main__bottom-input">
              {viewingLegacy || generationBlocked || conversationUnavailable ? null : (
                <>
                  {guestDailyCapReached ? <GuestLimitBlock /> : null}
                  <ChatInputBar
                    onSend={onSendStable}
                    disabled={inputDisabled}
                    loading={thinking}
                    usageLocked={guestDailyCapReached}
                    activeModeId={chatMode?.id || pendingModeId}
                    onModeChange={onModeChangeStable}
                    isAuthed={isAuthed}
                    imageConsentFromServer={imageAttachConsent}
                    surface={showEmptyUI ? 'home' : 'thread'}
                  />
                </>
              )}
            </div>

            <div className="parle-chat__disclaimer">
              <PrivacySpaceNote
                onClearGuestConversations={isAuthed ? undefined : handleClearAllGuestConversations}
                guestPersistenceMode={guestPersistenceMode}
              />
            </div>
          </div>
        </div>
      </div>
      <DeleteConversationDialog
        open={Boolean(pendingDelete)}
        title={pendingDelete?.title || liveSessionTitle}
        meta={pendingDeleteMeta}
        momentsCount={deleteMomentsCount}
        guest={!isAuthed}
        onCancel={() => setPendingDelete(null)}
        onConfirm={confirmDeleteConversation}
      />
    </VoiceLayoutShell>
    </ChatSessionProviders>
  )
}

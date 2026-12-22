import {
  createContext,
  memo,
  useCallback,
  useContext,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react'
import { createPortal } from 'react-dom'
import {
  ArrowUp,
  Check,
  ChevronDown,
  Compass,
  Heart,
  Loader2,
  Maximize2,
  Mic,
  Minimize2,
  Plus,
  Scale,
  Wind,
  X,
} from 'lucide-react'
import { cn } from '../../lib/cn'
import HavenModal from './HavenModal'
import { VoiceSessionProvider, useSharedVoiceSession } from './useVoiceSession'
import { VoiceThreadListen } from './VoiceListenSession'
import { LIMITS } from '../../lib/security/sanitize'
import {
  getModeById,
  getModeLabel,
  getModePanelBlurb,
  getModeShortLabel,
  MODE_PILL_ORDER,
  resolveSelectableModeId,
} from '../../lib/parle/modes'
import { loadUnsentDraft, saveUnsentDraft, clearUnsentDraft } from '../../lib/parle/unsentDraft'

const IMAGE_CONSENT_KEY = 'parle.image.consent.v1'
const MAX_IMAGE_BYTES = 5 * 1024 * 1024
const MAX_IMAGES = 2
const ACCEPTED_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif']
const TEXTAREA_MAX_HEIGHT = 120
const TEXTAREA_MIN_HEIGHT = 28

function resizeTextarea(el) {
  if (!el) return
  el.style.overflowY = 'hidden'
  el.style.height = `${TEXTAREA_MIN_HEIGHT}px`
  const next = Math.max(TEXTAREA_MIN_HEIGHT, Math.min(el.scrollHeight, TEXTAREA_MAX_HEIGHT))
  el.style.height = `${next}px`
  el.style.overflowY = next >= TEXTAREA_MAX_HEIGHT ? 'auto' : 'hidden'
}

const ComposerContext = createContext(null)

export function ChatComposerProvider({ children, restore, onOccupied, draftRef }) {
  const [draft, setDraftState] = useState('')
  const restoreKeyRef = useRef(null)

  useEffect(() => {
    const saved = loadUnsentDraft()
    if (!saved) return
    setDraftState((prev) => prev || saved)
    if (draftRef && !draftRef.current) draftRef.current = saved
  }, [draftRef])

  useEffect(() => {
    if (!restore || restore.key == null) return
    if (restoreKeyRef.current === restore.key) return
    restoreKeyRef.current = restore.key
    const next = String(restore.text || '')
    setDraftState(next)
    if (draftRef) draftRef.current = next
    saveUnsentDraft(next)
  }, [restore, draftRef])

  const setDraft = useCallback(
    (value) => {
      setDraftState((prev) => {
        const next = typeof value === 'function' ? value(prev) : value
        if (draftRef) draftRef.current = String(next || '')
        saveUnsentDraft(next)
        return next
      })
      onOccupied?.()
    },
    [onOccupied, draftRef],
  )

  const clearDraft = useCallback(() => {
    setDraftState('')
    if (draftRef) draftRef.current = ''
    clearUnsentDraft()
  }, [draftRef])

  const value = useMemo(
    () => ({ draft, setDraft, clearDraft }),
    [draft, setDraft, clearDraft],
  )

  return <ComposerContext.Provider value={value}>{children}</ComposerContext.Provider>
}

function VoiceSessionBridge({ children, disabled, conversationKey }) {
  const { draft, setDraft } = useComposerDraft()
  return (
    <VoiceSessionProvider
      setDraft={setDraft}
      draft={draft}
      disabled={disabled}
      conversationKey={conversationKey}
    >
      {children}
    </VoiceSessionProvider>
  )
}

export function ChatSessionProviders({
  children,
  restore,
  onOccupied,
  draftRef,
  voiceDisabled,
  conversationKey,
}) {
  return (
    <ChatComposerProvider restore={restore} onOccupied={onOccupied} draftRef={draftRef}>
      <VoiceSessionBridge disabled={voiceDisabled} conversationKey={conversationKey}>
        {children}
      </VoiceSessionBridge>
    </ChatComposerProvider>
  )
}

function useComposerDraft() {
  const shared = useContext(ComposerContext)
  const [localDraft, setLocalDraft] = useState('')
  if (shared) return shared
  return {
    draft: localDraft,
    setDraft: setLocalDraft,
    clearDraft: () => setLocalDraft(''),
  }
}

const MODE_ICONS = {
  cross: Compass,
  emotional: Heart,
  logical: Scale,
  vent: Wind,
}

function placeModePanel(trigger, panel) {
  if (!trigger || !panel) return
  const rect = trigger.getBoundingClientRect()
  const pad = 12
  const gap = 10
  const vw = window.innerWidth
  const vh = window.innerHeight
  const width = Math.min(360, vw - pad * 2)
  panel.style.boxSizing = 'border-box'
  panel.style.width = `${width}px`
  panel.style.maxWidth = `${vw - pad * 2}px`
  const height = panel.offsetHeight
  let left = rect.left
  if (left + width > vw - pad) left = vw - pad - width
  if (left < pad) left = pad
  let top = rect.top - height - gap
  if (top < pad) top = Math.min(rect.bottom + gap, Math.max(pad, vh - pad - height))
  panel.style.left = `${Math.round(left)}px`
  panel.style.top = `${Math.round(top)}px`
}

export function ModeSelect({
  modeId,
  onModeChange,
  disabled,
  locked = false,
  variant = 'compact',
}) {
  const [modeOpen, setModeOpen] = useState(false)
  const wrapRef = useRef(null)
  const triggerRef = useRef(null)
  const panelRef = useRef(null)
  const resolved = resolveSelectableModeId(modeId)

  useLayoutEffect(() => {
    if (!modeOpen) return undefined
    function update() {
      placeModePanel(triggerRef.current, panelRef.current)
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
  }, [modeOpen])

  useEffect(() => {
    if (!modeOpen) return undefined
    function onPointer(event) {
      if (wrapRef.current?.contains(event.target)) return
      if (panelRef.current?.contains(event.target)) return
      setModeOpen(false)
    }
    function onKey(event) {
      if (event.key === 'Escape') setModeOpen(false)
    }
    document.addEventListener('mousedown', onPointer)
    document.addEventListener('keydown', onKey)
    return () => {
      document.removeEventListener('mousedown', onPointer)
      document.removeEventListener('keydown', onKey)
    }
  }, [modeOpen])

  return (
    <div className={cn('relative shrink-0 parle-mode-selector', variant === 'home' && 'parle-voice-mode')} ref={wrapRef}>
      <button
        ref={triggerRef}
        type="button"
        onClick={() => {
          if (locked) return
          setModeOpen((open) => !open)
        }}
        disabled={disabled || locked}
        className="parle-chat-input__mode-trigger parle-voice-mode__compact"
        aria-expanded={modeOpen}
        aria-haspopup="listbox"
        aria-label={`Conversation mode: ${getModeLabel(resolved)}`}
      >
        <span className="parle-mode-selector__label">{getModeShortLabel(resolved)}</span>
        <ChevronDown
          size={14}
          strokeWidth={2}
          className={cn('parle-mode-selector__chevron', modeOpen && 'parle-mode-selector__chevron--open')}
          aria-hidden
        />
      </button>
      {modeOpen && typeof document !== 'undefined'
        ? createPortal(
            <div
              ref={panelRef}
              className="parle-mode-panel"
              role="listbox"
              aria-label="How can I help?"
            >
              <p className="parle-mode-panel__title">How can I help?</p>
              {MODE_PILL_ORDER.map((id) => {
                const mode = getModeById(id)
                const active = id === resolved
                const Icon = MODE_ICONS[id] || Compass
                return (
                  <button
                    key={id}
                    type="button"
                    role="option"
                    aria-selected={active}
                    onClick={() => {
                      setModeOpen(false)
                      onModeChange(mode)
                    }}
                    className={cn('parle-mode-panel__row', active && 'is-selected')}
                  >
                    <Icon size={16} strokeWidth={1.75} aria-hidden />
                    <span className="parle-mode-panel__copy">
                      <span className="parle-mode-panel__name">{getModeLabel(id)}</span>
                      <span className="parle-mode-panel__blurb">{getModePanelBlurb(id)}</span>
                    </span>
                    {active ? <Check size={15} strokeWidth={2.2} aria-hidden /> : null}
                  </button>
                )
              })}
            </div>,
            document.body,
          )
        : null}
    </div>
  )
}

function ChatInputBar({
  onSend,
  disabled,
  loading = false,
  usageLocked = false,
  activeModeId,
  onModeChange,
  isAuthed,
  imageConsentFromServer,
  showDisclaimer = false,
  surface = 'thread',
}) {
  const { draft, setDraft, clearDraft } = useComposerDraft()
  const [imageError, setImageError] = useState('')
  const [attachments, setAttachments] = useState([])
  const [showConsentModal, setShowConsentModal] = useState(false)
  const [imageConsent, setImageConsent] = useState(false)
  const [expandedWriting, setExpandedWriting] = useState(false)

  const fileInputRef = useRef(null)
  const textareaRef = useRef(null)
  const sendingRef = useRef(false)
  const wasDisabledRef = useRef(disabled)
  const voice = useSharedVoiceSession()

  const focusTextarea = useCallback(() => {
    const el = textareaRef.current
    if (!el || disabled || showConsentModal) return
    try {
      el.focus({ preventScroll: true })
    } catch {
      el.focus()
    }
  }, [disabled, showConsentModal])

  useEffect(() => {
    const wasDisabled = wasDisabledRef.current
    wasDisabledRef.current = disabled

    if (!wasDisabled || disabled || showConsentModal) return undefined

    const id = window.requestAnimationFrame(() => {
      focusTextarea()
    })
    return () => window.cancelAnimationFrame(id)
  }, [disabled, showConsentModal, focusTextarea])

  useEffect(() => {
    if (isAuthed) {
      setImageConsent(Boolean(imageConsentFromServer))
      return
    }
    try {
      setImageConsent(localStorage.getItem(IMAGE_CONSENT_KEY) === '1')
    } catch {
      setImageConsent(false)
    }
  }, [isAuthed, imageConsentFromServer])

  useEffect(() => {
    if (!imageError) return undefined
    const t = setTimeout(() => setImageError(''), 3000)
    return () => clearTimeout(t)
  }, [imageError])

  const resizeTextareaRef = useCallback(() => {
    resizeTextarea(textareaRef.current)
  }, [])

  useLayoutEffect(() => {
    resizeTextareaRef()
  }, [draft, resizeTextareaRef])

  useEffect(() => {
    resizeTextareaRef()
  }, [attachments.length, resizeTextareaRef])

  const persistImageConsent = useCallback(async () => {
    setImageConsent(true)
    if (isAuthed) {
      await fetch('/api/chat/context', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ image_attach_consent: true }),
      }).catch(() => null)
      return
    }
    try {
      localStorage.setItem(IMAGE_CONSENT_KEY, '1')
    } catch {
      /* ignore */
    }
  }, [isAuthed])

  const openFilePicker = useCallback(() => {
    fileInputRef.current?.click()
  }, [])

  const handleAttachClick = useCallback(() => {
    if (imageConsent) {
      openFilePicker()
      return
    }
    setShowConsentModal(true)
  }, [imageConsent, openFilePicker])

  const handleConsentContinue = useCallback(async () => {
    setShowConsentModal(false)
    await persistImageConsent()
    openFilePicker()
  }, [persistImageConsent, openFilePicker])

  const handleFiles = useCallback(
    (fileList) => {
      const files = Array.from(fileList || [])
      if (!files.length) return

      const remaining = MAX_IMAGES - attachments.length
      if (remaining <= 0) return

      files.slice(0, remaining).forEach((file) => {
        if (!ACCEPTED_TYPES.includes(file.type)) return
        if (file.size > MAX_IMAGE_BYTES) {
          setImageError('Image too large. Max 5MB.')
          return
        }
        const reader = new FileReader()
        reader.onload = () => {
          const dataUrl = String(reader.result || '')
          if (!dataUrl) return
          setAttachments((prev) => {
            if (prev.length >= MAX_IMAGES) return prev
            return [
              ...prev,
              { id: `${Date.now()}-${Math.random()}`, preview: dataUrl, dataUrl },
            ]
          })
        }
        reader.readAsDataURL(file)
      })
    },
    [attachments.length],
  )

  const removeAttachment = useCallback((id) => {
    setAttachments((prev) => prev.filter((a) => a.id !== id))
  }, [])

  const submitText = useCallback(
    (rawText) => {
      if (disabled || loading || sendingRef.current) return false
      const trimmed = String(rawText || '').trim()
      if (!trimmed && !attachments.length) return false
      if (trimmed.length > LIMITS.chatMessage) return false
      sendingRef.current = true
      const accepted = onSend({
        text: trimmed,
        images: attachments.map((a) => a.dataUrl),
        origin: 'typed',
      })
      if (accepted === false) {
        sendingRef.current = false
        return false
      }
      clearDraft()
      setAttachments([])
      window.setTimeout(() => {
        sendingRef.current = false
      }, 400)
      return true
    },
    [attachments, clearDraft, disabled, loading, onSend],
  )

  const handleSubmit = (e) => {
    e.preventDefault()
    submitText(draft)
  }

  const handleVoiceSend = () => {
    if (disabled || loading || sendingRef.current) return
    if (voice.session.status !== 'reviewing' || voice.session.closing) return
    const text = String(voice.session.committed || '').trim()
    if (!text || text.length > LIMITS.chatMessage) return
    const accepted = onSend({ text, images: [], origin: 'voice' })
    if (accepted === false) return
    voice.send()
    sendingRef.current = true
    clearDraft()
    window.setTimeout(() => {
      sendingRef.current = false
    }, 400)
  }

  const canSend =
    (String(draft || '').trim().length > 0 || attachments.length > 0) &&
    !disabled &&
    String(draft || '').length <= LIMITS.chatMessage
  const modeId = activeModeId || 'cross'
  const overLimit = String(draft || '').length > LIMITS.chatMessage
  const recording =
    voice.session.status === 'listening'
    || voice.session.status === 'paused'
    || voice.session.status === 'requesting'
  const reviewing = voice.session.status === 'reviewing'
  const transcribing = voice.session.status === 'transcribing'
  const hideComposer = reviewing || transcribing || (surface === 'home' && voice.active && reviewing)
  const threadVoicePanel = surface === 'thread' && (recording || reviewing || transcribing || voice.session.closing)

  useEffect(() => {
    if (!usageLocked) return
    const status = voice.session.status
    if (
      status === 'listening'
      || status === 'paused'
      || status === 'requesting'
      || status === 'transcribing'
      || voice.session.closing
    ) {
      voice.keepDraftAndClose()
    }
  }, [usageLocked, voice.keepDraftAndClose, voice.session.closing, voice.session.status])

  const activateMiniWave = async () => {
    if (recording && voice.session.status === 'listening') {
      voice.pause()
      return
    }
    if (voice.session.status === 'paused' || reviewing) {
      await voice.resume()
      return
    }
    await voice.start()
  }

  if (surface === 'home' && (recording || reviewing || transcribing)) {
    return null
  }

  return (
    <div className={cn('parle-chat__input-wrap', `parle-chat__input-wrap--${surface}`)}>
      {attachments.length > 0 && (
        <div className="mb-2 flex gap-2 justify-center">
          {attachments.map((item) => (
            <div key={item.id} className="relative shrink-0">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={item.preview}
                alt=""
                className="h-20 w-20 rounded-lg object-cover border border-border"
              />
              <button
                type="button"
                onClick={() => removeAttachment(item.id)}
                className="absolute -top-1.5 -right-1.5 h-5 w-5 rounded-full bg-card border border-border grid place-items-center text-muted-foreground hover:text-foreground"
                aria-label="Remove image"
              >
                <X size={12} />
              </button>
            </div>
          ))}
        </div>
      )}

      {imageError && (
        <p className="mb-2 text-[10px] text-muted-foreground">{imageError}</p>
      )}
      {overLimit && (
        <p className="mb-2 text-[10px] text-muted-foreground" role="alert">
          This is too long to send in one go. Trim a little, or split it.
        </p>
      )}

      {threadVoicePanel ? (
        <div className="parle-voice-composer__card parle-voice-composer__card--thread parle-voice-composer__card--voice">
          <VoiceThreadListen disabled={disabled || loading} onSendVoice={handleVoiceSend} />
        </div>
      ) : null}

      {!hideComposer && !threadVoicePanel ? (
      <form onSubmit={handleSubmit} aria-busy={loading || undefined} className="parle-voice-composer">
        <input
          ref={fileInputRef}
          type="file"
          accept={ACCEPTED_TYPES.join(',')}
          multiple
          className="hidden"
          onChange={(e) => {
            handleFiles(e.target.files)
            e.target.value = ''
          }}
        />

        <div className={cn('parle-voice-composer__card', surface === 'thread' && 'parle-voice-composer__card--thread', expandedWriting && 'parle-canvas-composer is-expanded')}>
          <div className="parle-voice-composer__row">
            {surface === 'thread' ? (
              <button
                type="button"
                onClick={handleAttachClick}
                disabled={disabled || attachments.length >= MAX_IMAGES}
                className="parle-voice-composer__attach"
                aria-label="Attach image"
              >
                <Plus size={18} strokeWidth={1.75} />
              </button>
            ) : null}
            <textarea
              ref={textareaRef}
              value={draft}
              onChange={(e) => {
                setDraft(e.target.value)
                resizeTextarea(e.target)
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault()
                  handleSubmit(e)
                }
              }}
              rows={1}
              placeholder="Or write what's on your mind..."
              className="parle-voice-composer__field"
              disabled={disabled || recording}
              maxLength={LIMITS.chatMessage}
            />
          </div>

          <div className="parle-voice-composer__tools">
            <ModeSelect
              modeId={modeId}
              onModeChange={onModeChange}
              disabled={disabled}
              locked={recording}
              variant="compact"
            />
            <button
              type="button"
              className="parle-canvas-iconbtn"
              onClick={() => setExpandedWriting((open) => !open)}
              aria-label={expandedWriting ? 'Minimize writing space' : 'Expand writing space'}
            >
              {expandedWriting ? <Minimize2 size={16} /> : <Maximize2 size={16} />}
            </button>
            <button
              type="button"
              className={cn(
                'parle-voice-mini parle-voice-mini--icon',
                recording && 'is-live',
              )}
              onClick={activateMiniWave}
              disabled={disabled || loading || !voice.available}
              aria-label={
                !voice.available
                  ? 'Voice is not available in this browser'
                  : recording
                    ? voice.session.status === 'listening'
                      ? 'Pause recording'
                      : 'Resume recording'
                    : 'Start voice message'
              }
            >
              <Mic size={18} strokeWidth={1.85} aria-hidden />
            </button>
            <button
              type="submit"
              className="parle-voice-send"
              disabled={loading || !canSend}
              aria-label={loading ? 'Waiting for response' : 'Send'}
            >
              {loading ? (
                <Loader2 size={18} strokeWidth={2.25} className="animate-spin" />
              ) : (
                <ArrowUp size={18} strokeWidth={2.5} />
              )}
            </button>
          </div>
        </div>
        {voice.unavailableReason ? (
          <p className="parle-voice-privacy" role="status">
            {voice.unavailableReason} You can still type.
          </p>
        ) : null}
        {surface === 'thread' && voice.session.status === 'error' && voice.session.error ? (
          <p className="parle-voice-privacy" role="alert">
            {voice.session.error} You can still type.
          </p>
        ) : null}
      </form>
      ) : null}

      {showDisclaimer && (
        <p className="mt-2 text-center text-[9px] italic text-muted-foreground opacity-[0.35] leading-relaxed px-2">
          parlé can make mistakes. This is not a substitute for professional help.
        </p>
      )}

      {showConsentModal && (
        <HavenModal onClose={() => setShowConsentModal(false)} small>
          <h2 className="font-serif text-[18px] text-foreground">Before you attach an image</h2>
          <p className="mt-3 text-[12px] text-muted-foreground leading-relaxed">
            Screenshots may contain private conversations belonging to other people. By attaching,
            you confirm the content is yours to share and you understand parlé&apos;s AI will read
            it to help support you.
          </p>
          <p className="mt-2 text-[12px] text-muted-foreground leading-relaxed">
            This is not stored beyond your current session.
          </p>
          <div className="mt-6 flex flex-col sm:flex-row gap-2">
            <button
              type="button"
              onClick={handleConsentContinue}
              className="h-10 px-4 rounded-xl bg-primary text-primary-foreground text-[11px] hover:opacity-90 transition"
            >
              I understand, continue
            </button>
            <button
              type="button"
              onClick={() => setShowConsentModal(false)}
              className="h-10 px-4 rounded-xl border border-border text-[11px] text-muted-foreground hover:text-foreground transition"
            >
              Cancel
            </button>
          </div>
        </HavenModal>
      )}
    </div>
  )
}

export default memo(ChatInputBar)

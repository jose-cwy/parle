import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { X } from 'lucide-react'
import { cn } from '../../lib/cn'
import {
  DEFAULT_SETTINGS_CACHE,
  readSettingsCache,
  writeSettingsCache,
} from '../../lib/parle/settingsCache'
import { memoryContractCopy, memoryKindsCopy } from '../../lib/parle/memorySettingsCopy'
import { fetchAuthUser, getCachedAuthUser, setCachedAuthUser } from '../../lib/authSession'
import HavenModal from './HavenModal'

function PrivacyToggle({ label, description, checked, disabled, onToggle }) {
  return (
    <div className="flex items-start justify-between gap-4 border-t border-border/70 mt-5 pt-4 first:mt-0 first:pt-0 first:border-t-0">
      <div className="min-w-0">
        <p className="text-[12px] font-medium text-foreground">{label}</p>
        <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">{description}</p>
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        aria-label={label}
        disabled={disabled}
        onClick={() => {
          if (!disabled) onToggle()
        }}
        className={cn(
          'relative shrink-0 h-7 w-12 rounded-full transition-colors duration-200',
          checked ? 'bg-clay' : 'bg-border',
          disabled && 'opacity-50 cursor-not-allowed',
        )}
      >
        <span
          className={cn(
            'absolute top-0.5 left-0.5 h-6 w-6 rounded-full bg-card shadow transition-transform duration-200',
            checked && 'translate-x-5',
          )}
        />
      </button>
    </div>
  )
}

function DisplayNameField({ value, draft, disabled, saving, onDraftChange, onSave }) {
  const trimmedDraft = String(draft || '').trim()
  const trimmedSaved = String(value || '').trim()
  const canSave = !disabled && !saving && trimmedDraft.length > 0 && trimmedDraft !== trimmedSaved

  return (
    <div className="border-t border-border/70 mt-5 pt-4 first:mt-0 first:pt-0 first:border-t-0">
      <p className="text-[12px] font-medium text-foreground">Displayed name</p>
      <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
        How parlé greets you in chat and across the app. Only visible to you.
      </p>
      <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:items-center">
        <input
          type="text"
          value={draft}
          maxLength={50}
          disabled={disabled || saving}
          onChange={(e) => onDraftChange(e.target.value)}
          placeholder={trimmedSaved || 'Your name'}
          className="h-9 w-full min-w-0 flex-1 rounded-lg border border-border bg-card px-3 text-[12px] text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-clay/30 disabled:opacity-50"
          aria-label="Displayed name"
        />
        <button
          type="button"
          disabled={!canSave}
          onClick={onSave}
          className="h-9 shrink-0 rounded-lg bg-primary px-4 text-[11px] font-medium text-primary-foreground hover:opacity-90 transition disabled:opacity-40"
        >
          Save
        </button>
      </div>
    </div>
  )
}

function DisplayNameSkeleton() {
  return (
    <div className="border-t border-border/70 mt-5 pt-4" aria-hidden>
      <div className="h-3 w-28 rounded bg-border/70 animate-pulse" />
      <div className="mt-2 h-2 w-full max-w-sm rounded bg-border/50 animate-pulse" />
      <div className="mt-3 h-9 w-full rounded-lg bg-border/60 animate-pulse" />
    </div>
  )
}

function PrivacyToggleSkeleton() {
  return (
    <div
      className="flex items-start justify-between gap-4 border-t border-border/70 mt-5 pt-4 first:mt-0 first:pt-0 first:border-t-0"
      aria-hidden
    >
      <div className="min-w-0 flex-1 space-y-2">
        <div className="h-3 w-36 max-w-full rounded bg-border/70 animate-pulse" />
        <div className="h-2 w-full rounded bg-border/50 animate-pulse" />
        <div className="h-2 w-[88%] rounded bg-border/50 animate-pulse" />
      </div>
      <div className="h-7 w-12 shrink-0 rounded-full bg-border/70 animate-pulse" />
    </div>
  )
}

function applySettings(setters, settings, options = {}) {
  setters.setMemoryEnabled(Boolean(settings.memory_enabled))
  setters.setPersonalisationEnabled(Boolean(settings.personalisation_enabled))
  if (settings.preferred_name != null) {
    setters.setPreferredName(String(settings.preferred_name))
    if (!options.keepDisplayNameDraft) {
      setters.setPreferredNameDraft(String(settings.preferred_name))
    }
  }
}

export function useParleSettings(isAuthed = true) {
  const cached = readSettingsCache()
  const [memoryEnabled, setMemoryEnabled] = useState(
    () => cached?.memory_enabled ?? DEFAULT_SETTINGS_CACHE.memory_enabled,
  )
  const [personalisationEnabled, setPersonalisationEnabled] = useState(
    () => cached?.personalisation_enabled ?? DEFAULT_SETTINGS_CACHE.personalisation_enabled,
  )
  const [preferredName, setPreferredName] = useState('')
  const [preferredNameDraft, setPreferredNameDraft] = useState('')
  const preferredNameRef = useRef(preferredName)
  const preferredNameDraftRef = useRef(preferredNameDraft)
  preferredNameRef.current = preferredName
  preferredNameDraftRef.current = preferredNameDraft
  const [savingName, setSavingName] = useState(false)
  const [hydrating, setHydrating] = useState(() => isAuthed && !cached)
  const [hasCache, setHasCache] = useState(() => Boolean(cached))
  const [confirmReset, setConfirmReset] = useState(false)
  const [resetting, setResetting] = useState(false)
  const [livingGroups, setLivingGroups] = useState([])
  const [livingLoading, setLivingLoading] = useState(false)
  const [deletingFactId, setDeletingFactId] = useState('')
  const [lastSessionSummary, setLastSessionSummary] = useState(null)
  const [summaryLoading, setSummaryLoading] = useState(false)
  const [confirmClearSummary, setConfirmClearSummary] = useState(false)
  const [clearingSummary, setClearingSummary] = useState(false)
  const [status, setStatus] = useState('')
  const [statusVisible, setStatusVisible] = useState(false)
  const [saving, setSaving] = useState(false)
  const statusTimerRef = useRef(null)
  const syncAbortRef = useRef(null)
  const patchSeqRef = useRef(0)
  const togglingRef = useRef(false)
  const lastPatchAtRef = useRef(0)
  const PATCH_DEBOUNCE_MS = 400

  const setters = {
    setMemoryEnabled,
    setPersonalisationEnabled,
    setPreferredName,
    setPreferredNameDraft,
  }

  async function loadLivingProfile() {
    if (!isAuthed) return
    setLivingLoading(true)
    try {
      const res = await fetch('/api/user/living-profile')
      if (!res.ok) return
      const data = await res.json()
      setLivingGroups(Array.isArray(data?.groups) ? data.groups : [])
    } catch {
      setLivingGroups([])
    } finally {
      setLivingLoading(false)
    }
  }

  async function loadLastSessionSummary() {
    if (!isAuthed) return
    setSummaryLoading(true)
    try {
      const res = await fetch('/api/user/last-session-summary')
      if (!res.ok) return
      const data = await res.json()
      setLastSessionSummary(data?.summary ? String(data.summary) : null)
    } catch {
      setLastSessionSummary(null)
    } finally {
      setSummaryLoading(false)
    }
  }

  function showStatus(message) {
    setStatus(message)
    setStatusVisible(true)
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current)
    statusTimerRef.current = setTimeout(() => {
      setStatusVisible(false)
      statusTimerRef.current = setTimeout(() => setStatus(''), 300)
    }, 2200)
  }

  const syncFromServer = useCallback(async () => {
    if (!isAuthed) {
      setHydrating(false)
      return null
    }

    if (syncAbortRef.current) syncAbortRef.current.abort()
    const controller = new AbortController()
    syncAbortRef.current = controller

    try {
      const res = await fetch('/api/user/settings', { signal: controller.signal })
      if (!res.ok) return null
      const data = await res.json()
      if (!data || controller.signal.aborted || patchSeqRef.current > 0) return null

      const draft = String(preferredNameDraftRef.current || '').trim()
      const savedName = String(preferredNameRef.current || '').trim()
      applySettings(setters, data, {
        keepDisplayNameDraft: draft.length > 0 && draft !== savedName,
      })
      writeSettingsCache(data)

      const cachedUser = getCachedAuthUser()
      if (cachedUser && data.preferred_name != null) {
        setCachedAuthUser({ ...cachedUser, preferred_name: data.preferred_name || null })
      }

      setHasCache(true)
      return data
    } catch (error) {
      if (error?.name === 'AbortError') return null
      return null
    } finally {
      if (!controller.signal.aborted) {
        setHydrating(false)
      }
    }
  }, [isAuthed])

  useEffect(() => {
    if (!isAuthed) {
      setHydrating(false)
      return undefined
    }

    const cachedOnMount = readSettingsCache()
    const authUser = getCachedAuthUser()
    if (authUser?.preferred_name) {
      setPreferredName(String(authUser.preferred_name))
      setPreferredNameDraft(String(authUser.preferred_name))
    }
    if (cachedOnMount) {
      applySettings(setters, cachedOnMount)
      setHasCache(true)
      setHydrating(false)
    } else {
      setHydrating(true)
    }

    void syncFromServer()
    void loadLivingProfile()
    void loadLastSessionSummary()

    return () => {
      if (syncAbortRef.current) syncAbortRef.current.abort()
      if (statusTimerRef.current) clearTimeout(statusTimerRef.current)
    }
  }, [isAuthed, syncFromServer])

  async function patchSetting(field, next, successMessage, revert) {
    if (saving) return false

    const now = Date.now()
    if (now - lastPatchAtRef.current < PATCH_DEBOUNCE_MS) return false
    lastPatchAtRef.current = now

    const seq = ++patchSeqRef.current
    setSaving(true)
    setStatus('')

    try {
      const res = await fetch('/api/user/settings', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ [field]: next }),
      })

      if (seq !== patchSeqRef.current) return false

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        revert()
        if (res.status === 429) {
          showStatus(data?.message || 'too many requests. please wait.')
        } else {
          showStatus("couldn't save, try again")
        }
        return false
      }

      const data = await res.json()
      if (seq !== patchSeqRef.current) return false

      const draft = String(preferredNameDraftRef.current || '').trim()
      const savedName = String(preferredNameRef.current || '').trim()
      applySettings(setters, data, {
        keepDisplayNameDraft: draft.length > 0 && draft !== savedName,
      })
      writeSettingsCache(data)

      if (process.env.NODE_ENV === 'development') {
        console.log(`[parle settings] saved ${field}: ${next}`)
      }

      showStatus(successMessage)
      return true
    } catch {
      if (seq === patchSeqRef.current) {
        revert()
        showStatus("couldn't save, try again")
      }
      return false
    } finally {
      if (seq === patchSeqRef.current) {
        patchSeqRef.current = 0
        setSaving(false)
      }
    }
  }

  async function toggleMemory() {
    if (togglingRef.current || saving || (hydrating && !hasCache)) return
    togglingRef.current = true
    const prev = memoryEnabled
    const next = !prev
    setMemoryEnabled(next)
    try {
      await patchSetting(
        'memory_enabled',
        next,
        next ? 'Conversation memory turned on.' : 'Conversation memory turned off.',
        () => setMemoryEnabled(prev),
      )
    } finally {
      togglingRef.current = false
    }
  }

  async function togglePersonalisation() {
    if (togglingRef.current || saving || (hydrating && !hasCache)) return
    togglingRef.current = true
    const prev = personalisationEnabled
    const next = !prev
    setPersonalisationEnabled(next)
    try {
      await patchSetting(
        'personalisation_enabled',
        next,
        next ? 'Personalisation turned on.' : 'Personalisation turned off.',
        () => setPersonalisationEnabled(prev),
      )
    } finally {
      togglingRef.current = false
    }
  }

  async function saveDisplayName() {
    if (saving || savingName || (hydrating && !hasCache)) return

    const trimmed = String(preferredNameDraft || '').trim()
    if (!trimmed || trimmed === String(preferredName || '').trim()) return

    setSavingName(true)
    setStatus('')

    try {
      const res = await fetch('/api/auth/preferred-name', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ preferred_name: trimmed }),
      })

      if (!res.ok) {
        const data = await res.json().catch(() => ({}))
        showStatus(data?.error || "couldn't save, try again")
        return
      }

      const payload = await res.json().catch(() => null)
      const saved = payload?.user?.preferred_name ?? trimmed
      setPreferredName(saved)
      setPreferredNameDraft(saved)
      if (payload?.user) {
        setCachedAuthUser(payload.user)
      } else {
        await fetchAuthUser({ force: true })
      }
      showStatus('Display name updated.')
    } catch {
      showStatus("couldn't save, try again")
    } finally {
      setSavingName(false)
    }
  }

  async function deleteLivingFact(id) {
    if (!id || deletingFactId) return
    setDeletingFactId(id)
    try {
      const res = await fetch(`/api/user/living-profile?id=${encodeURIComponent(id)}`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      })
      if (res.ok) {
        const data = await res.json()
        setLivingGroups(Array.isArray(data?.groups) ? data.groups : [])
        showStatus('Removed.')
      } else {
        showStatus('Could not remove that memory. It is still saved.')
      }
    } catch {
      showStatus('Could not remove that memory. It is still saved.')
    } finally {
      setDeletingFactId('')
    }
  }

  async function resetPreferences() {
    setResetting(true)
    setStatus('')
    try {
      const res = await fetch('/api/user/parle-settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ action: 'reset-preferences' }),
      })
      if (res.ok) {
        showStatus('Preferences reset.')
        setConfirmReset(false)
        setLivingGroups([])
        await loadLastSessionSummary()
      } else {
        showStatus("couldn't save, try again")
      }
    } catch {
      showStatus("couldn't save, try again")
    } finally {
      setResetting(false)
    }
  }

  async function clearLastSession() {
    if (clearingSummary) return
    setClearingSummary(true)
    try {
      const res = await fetch('/api/user/last-session-summary', { method: 'DELETE' })
      if (res.ok) {
        setLastSessionSummary(null)
        setConfirmClearSummary(false)
        showStatus('Last-session note cleared.')
      } else {
        showStatus("couldn't save, try again")
      }
    } catch {
      showStatus("couldn't save, try again")
    } finally {
      setClearingSummary(false)
    }
  }

  return {
    memoryEnabled,
    personalisationEnabled,
    preferredName,
    preferredNameDraft,
    setPreferredNameDraft,
    hydrating,
    hasCache,
    togglesReady: hasCache || !hydrating,
    confirmReset,
    setConfirmReset,
    resetting,
    saving,
    savingName,
    status,
    statusVisible,
    toggleMemory,
    togglePersonalisation,
    saveDisplayName,
    resetPreferences,
    livingGroups,
    livingLoading,
    deletingFactId,
    deleteLivingFact,
    lastSessionSummary,
    summaryLoading,
    confirmClearSummary,
    setConfirmClearSummary,
    clearingSummary,
    clearLastSession,
    refreshSettings: syncFromServer,
  }
}

function AccountDeleteBlock({ compact }) {
  const [open, setOpen] = useState(false)
  const [phrase, setPhrase] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function submit() {
    if (phrase !== 'DELETE MY ACCOUNT') {
      setError('Type DELETE MY ACCOUNT to confirm.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const res = await fetch('/api/user/account', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ confirm: 'DELETE MY ACCOUNT' }),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) {
        setError(payload.error || 'This account could not be fully removed.')
        setBusy(false)
        return
      }
      window.location.assign('/login')
    } catch {
      setError('This account could not be fully removed.')
      setBusy(false)
    }
  }

  return (
    <div className={cn('border-t border-border/70', compact ? 'mt-5 pt-4' : 'mt-6 pt-5')}>
      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="text-[11px] text-muted-foreground hover:text-foreground transition"
        >
          Delete my account
        </button>
      ) : (
        <div className="space-y-3" data-account-delete="confirm">
          <p className="text-[11px] text-muted-foreground leading-relaxed">
            This removes your account and the signed-in records parlé stores for it, including chats, notes, Moments, Chapters recordings and stills, and Historical Journal pages. Guest chats left in a browser, provider copies, and any backups or logs outside the live application are not removed.
          </p>
          <label className="block text-[11px] text-muted-foreground">
            Type DELETE MY ACCOUNT
            <input
              type="text"
              value={phrase}
              onChange={(event) => setPhrase(event.target.value)}
              className="mt-1 w-full h-8 rounded-lg border border-border bg-transparent px-2 text-[12px] text-foreground"
              autoComplete="off"
            />
          </label>
          {error ? <p className="text-[11px] text-destructive" role="alert">{error}</p> : null}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={submit}
              disabled={busy}
              className="h-8 px-3.5 rounded-lg bg-primary text-primary-foreground text-[11px] hover:opacity-90 disabled:opacity-50"
            >
              {busy ? 'Removing…' : 'Delete account'}
            </button>
            <button
              type="button"
              onClick={() => { setOpen(false); setPhrase(''); setError('') }}
              className="h-8 px-3.5 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export function ParleSettingsPanel({
  compact = false,
  isAuthed = true,
  settings: settingsProp,
  guestImportAvailable = false,
  guestConversationCount = 0,
  onImportGuestConversations,
}) {
  const internalSettings = useParleSettings(isAuthed && !settingsProp)
  const settings = settingsProp || internalSettings
  const {
    memoryEnabled,
    personalisationEnabled,
    preferredName,
    preferredNameDraft,
    setPreferredNameDraft,
    hydrating,
    togglesReady,
    confirmReset,
    setConfirmReset,
    resetting,
    saving,
    savingName,
    status,
    statusVisible,
    toggleMemory,
    togglePersonalisation,
    saveDisplayName,
    resetPreferences,
    livingGroups,
    livingLoading,
    deletingFactId,
    deleteLivingFact,
    lastSessionSummary,
    summaryLoading,
    confirmClearSummary,
    setConfirmClearSummary,
    clearingSummary,
    clearLastSession,
  } = settings

  const togglesDisabled = !togglesReady || saving || savingName
  const showSkeleton = hydrating && !togglesReady

  if (!isAuthed) {
    return (
      <div className={compact ? '' : 'mt-2'}>
        {!compact && (
          <>
            <p className="text-[9px] uppercase tracking-[0.24em] text-muted-foreground">parlé</p>
            <h2 className="mt-2 font-serif text-[22px] text-foreground">Chat preferences</h2>
          </>
        )}
        <p className={cn('text-[12px] text-muted-foreground leading-relaxed', compact ? 'mt-0' : 'mt-6')}>
          Sign in to manage chat preferences and memory settings.
        </p>
        <Link
          href="/login"
          className="inline-block mt-4 h-9 px-4 rounded-xl bg-primary text-primary-foreground text-[11px] leading-9 hover:opacity-90 transition"
        >
          Log in
        </Link>
      </div>
    )
  }

  return (
    <>
      {!compact && (
        <>
          <p className="text-[9px] uppercase tracking-[0.24em] text-muted-foreground">parlé</p>
          <h2 className="mt-2 font-serif text-[22px] text-foreground">Chat preferences</h2>
        </>
      )}

      <div className={cn(compact ? 'mt-0' : 'mt-2')}>
        {showSkeleton ? (
          <DisplayNameSkeleton />
        ) : (
          <DisplayNameField
            value={preferredName}
            draft={preferredNameDraft}
            disabled={!togglesReady}
            saving={savingName}
            onDraftChange={setPreferredNameDraft}
            onSave={saveDisplayName}
          />
        )}
        <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed">
          Older written pages live in the{' '}
          <Link href="/journal" className="underline underline-offset-4">
            Historical Journal
          </Link>
          . It is an archive only — new writing is not offered there.
        </p>
        <p className="mt-2 text-[11px] text-muted-foreground leading-relaxed">
          Storage, AI processing, and deletion limits are in the{' '}
          <Link href="/privacy" className="underline underline-offset-4">
            Privacy notice
          </Link>
          .
        </p>
      </div>

      <div className={cn(compact ? 'mt-5' : 'mt-6')}>
        {showSkeleton ? (
          <>
            <PrivacyToggleSkeleton />
            <PrivacyToggleSkeleton />
          </>
        ) : (
          <>
            <PrivacyToggle
              label="Remember my conversations"
              description="When on, parlé may keep a last-session note and learn people or situation details you said. Turning this off pauses new remembering. It does not delete chats or notes already stored."
              checked={memoryEnabled}
              disabled={togglesDisabled}
              onToggle={toggleMemory}
            />
            <PrivacyToggle
              label="Personalise my experience"
              description="When on, parlé may adjust how replies feel from how you write. With memory off, it will not extract people or relationship facts. Turning this off stops using learned style immediately. Stored notes stay until you remove them."
              checked={personalisationEnabled}
              disabled={togglesDisabled}
              onToggle={togglePersonalisation}
            />
            <p className="mt-3 text-[11px] text-muted-foreground leading-relaxed">
              {memoryContractCopy({ memoryEnabled, personalisationEnabled })}
            </p>
            <p className="mt-2 text-[11px] text-muted-foreground leading-relaxed">{memoryKindsCopy()}</p>
            <p className="mt-2 text-[11px] text-muted-foreground leading-relaxed">
              A removed fact is kept from returning if mentioned again, but the original conversation can still contain it.
            </p>
            {process.env.NEXT_PUBLIC_PARLE_GOOGLE_SIGNIN !== 'false' ? (
            <div className="mt-4">
              <p className="text-[12px] font-medium text-foreground">Google sign-in</p>
              <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
                Confirm your email first, then connect Google to the same space. We never merge accounts just because the emails match.
              </p>
              <a
                href="/api/auth/google/start"
                className="inline-block mt-3 h-9 px-4 rounded-xl border border-border text-[11px] leading-9 hover:bg-secondary/60 transition"
              >
                Continue with Google
              </a>
            </div>
            ) : null}
          </>
        )}
      </div>

      {!showSkeleton ? (
        <div className={cn('border-t border-border/70', compact ? 'mt-5 pt-4' : 'mt-6 pt-5')}>
          <p className="text-[12px] font-medium text-foreground">Last-session note</p>
          <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
            A short encrypted note from your last remembered chat. Clearing it does not delete the conversation.
          </p>
          {summaryLoading ? (
            <p className="mt-2 text-[11px] text-muted-foreground">Loading…</p>
          ) : lastSessionSummary ? (
            <p className="mt-3 text-[12px] text-foreground leading-relaxed whitespace-pre-wrap">{lastSessionSummary}</p>
          ) : (
            <p className="mt-3 text-[12px] text-muted-foreground">No last-session note is stored right now.</p>
          )}
          {lastSessionSummary ? (
            !confirmClearSummary ? (
              <button
                type="button"
                onClick={() => setConfirmClearSummary(true)}
                className="mt-3 text-[11px] text-muted-foreground hover:text-foreground"
              >
                Clear last-session note
              </button>
            ) : (
              <div className="mt-3 space-y-2">
                <p className="text-[11px] text-muted-foreground leading-relaxed">
                  Remove this note only. Your chats stay in the conversation list.
                </p>
                <div className="flex gap-2">
                  <button
                    type="button"
                    onClick={clearLastSession}
                    disabled={clearingSummary}
                    className="h-8 px-3.5 rounded-lg bg-primary text-primary-foreground text-[11px] hover:opacity-90 disabled:opacity-50"
                  >
                    Confirm clear
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearSummary(false)}
                    className="h-8 px-3.5 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-foreground"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            )
          ) : null}
        </div>
      ) : null}

      {!showSkeleton && Array.isArray(livingGroups) && livingGroups.length > 0 ? (
        <div className={cn('border-t border-border/70', compact ? 'mt-5 pt-4' : 'mt-6 pt-5')}>
          <p className="text-[12px] font-medium text-foreground">What parlé remembers</p>
          <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
            Encrypted on your account. Removing a fact keeps it from coming back if it is mentioned again. The original conversation can still contain that information. Resetting learned preferences is how you allow remembering from scratch.
          </p>
          <div className="mt-3 space-y-4">
            {livingGroups.map((group) => (
              <div key={group.label}>
                <p className="text-[10px] uppercase tracking-[0.18em] text-muted-foreground">{group.label}</p>
                <ul className="mt-2 space-y-2">
                  {(group.items || []).map((item) => (
                    <li key={item.id} className="flex items-start justify-between gap-3">
                      <p className="text-[12px] text-foreground leading-relaxed">{item.text}</p>
                      <button
                        type="button"
                        onClick={() => deleteLivingFact?.(item.id)}
                        disabled={deletingFactId === item.id}
                        className="shrink-0 text-[10px] text-muted-foreground hover:text-foreground disabled:opacity-50"
                      >
                        Remove
                      </button>
                    </li>
                  ))}
                </ul>
              </div>
            ))}
          </div>
          {livingLoading ? (
            <p className="mt-2 text-[10px] text-muted-foreground">Updating…</p>
          ) : null}
        </div>
      ) : null}

      {guestImportAvailable && onImportGuestConversations ? (
        <div className={cn('border-t border-border/70', compact ? 'mt-5 pt-4' : 'mt-6 pt-5')}>
          <p className="text-[12px] font-medium text-foreground">Conversations on this browser</p>
          <p className="mt-1 text-[11px] text-muted-foreground leading-relaxed">
            {guestConversationCount === 1
              ? '1 guest conversation is still stored locally. Importing copies it into this account. The local copy stays until you delete it.'
              : `${guestConversationCount} guest conversations are still stored locally. Importing copies them into this account. Local copies stay until you delete them.`}
          </p>
          <button
            type="button"
            onClick={onImportGuestConversations}
            className="mt-3 h-8 px-3.5 rounded-lg border border-border text-[11px] text-foreground hover:bg-secondary/60"
          >
            Import conversations
          </button>
        </div>
      ) : null}

      <AccountDeleteBlock compact={compact} />

      <div className={cn('border-t border-border/70', compact ? 'mt-5 pt-4' : 'mt-6 pt-5')}>
        {!confirmReset ? (
          <button
            type="button"
            onClick={() => setConfirmReset(true)}
            className="text-[11px] text-muted-foreground hover:text-foreground transition"
          >
            Reset my preferences
          </button>
        ) : (
          <div className="space-y-3">
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              This will clear learned people, patterns, and writing style, including deletion protections. It does not delete your conversation list. Are you sure?
            </p>
            <div className="flex gap-2">
              <button
                type="button"
                onClick={resetPreferences}
                disabled={resetting}
                className="h-8 px-3.5 rounded-lg bg-primary text-primary-foreground text-[11px] hover:opacity-90 disabled:opacity-50"
              >
                Confirm
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="h-8 px-3.5 rounded-lg border border-border text-[11px] text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </div>

      {status ? (
        <p
          className={cn(
            'mt-3 text-[10px] text-muted-foreground parle-settings-status',
            statusVisible ? 'parle-settings-status--visible' : 'parle-settings-status--hidden',
          )}
        >
          {status}
        </p>
      ) : null}
    </>
  )
}

export function ParleSettingsPopup({
  open,
  onClose,
  isAuthed,
  guestImportAvailable = false,
  guestConversationCount = 0,
  onImportGuestConversations,
}) {
  const settings = useParleSettings(isAuthed)

  useEffect(() => {
    if (!open) return undefined
    function onKeyDown(e) {
      if (e.key === 'Escape') onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, onClose])

  if (!open) return null

  return (
    <HavenModal onClose={onClose} small labelledBy="parle-settings-title">
      <div className="parle-settings-popup">
        <div className="parle-settings-popup__header">
          <h2 id="parle-settings-title" className="font-serif text-[18px] text-foreground">
            Settings
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="parle-settings-popup__close"
            aria-label="Close settings"
          >
            <X size={18} strokeWidth={1.75} />
          </button>
        </div>
        <div className="parle-settings-popup__body">
          <ParleSettingsPanel
            compact
            isAuthed={isAuthed}
            settings={settings}
            guestImportAvailable={guestImportAvailable}
            guestConversationCount={guestConversationCount}
            onImportGuestConversations={onImportGuestConversations}
          />
        </div>
      </div>
    </HavenModal>
  )
}

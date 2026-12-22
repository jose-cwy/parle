import { useEffect, useMemo, useState } from 'react'
import Link from 'next/link'
import { Lock, ShieldCheck, X } from 'lucide-react'
import HavenPageTopbar from './HavenPageTopbar'
import HavenModal from './HavenModal'
import LockedEntryPanel from './LockedEntryPanel'
import { todayKey, isFutureDate } from '../../lib/haven/dates'
import { calendarDateKeyFromEntry } from '../../lib/journal'
import { journalClientHeaders } from '../../lib/journalClientDate'
import WallCalendar from './WallCalendar'
import { useTopProgress } from '../../lib/hooks/useTopProgress'
import ParleRouteShell from '../ParleRouteShell'

const PRIVACY_KEY = 'hsc.journal.privacy.v1'
const PRIVACY_KEY_LEGACY = 'hsc.diary.privacy.v1'

function groupEntriesByDate(entries) {
  const map = new Map()
  entries.forEach((entry) => {
    const key = calendarDateKeyFromEntry(entry)
    if (!key) return
    const existing = map.get(key)
    if (!existing || Number(entry.id) > Number(existing.id)) {
      map.set(key, entry)
    }
  })
  return map
}

const MSG_FUTURE = "Tomorrow's page will open when it arrives."
const MSG_EMPTY_DAY = 'There is no written page for this day. New chapters are recorded, not written.'
const PRIVACY_COPY =
  'Your journal is saved privately to your account and encrypted at rest. Your entries are not automatically sent to the AI or used as conversational memory.'

function formatJournalDate(dateKey) {
  return new Date(`${dateKey}T12:00:00`).toLocaleDateString(undefined, {
    weekday: 'long',
    month: 'long',
    day: 'numeric',
  })
}

function isMobileJournalViewport() {
  if (typeof window === 'undefined') return false
  return window.matchMedia('(max-width: 767px)').matches
}

export default function HavenJournal() {
  const [entries, setEntries] = useState([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')
  const [today, setToday] = useState('')
  const [viewing, setViewing] = useState(null)
  const [showPrivacy, setShowPrivacy] = useState(false)
  const [notice, setNotice] = useState('')
  const [mobileSheetDate, setMobileSheetDate] = useState(null)
  const [pendingDeleteId, setPendingDeleteId] = useState(null)
  const [deleting, setDeleting] = useState(false)
  const [desktopLayout, setDesktopLayout] = useState(false)

  async function fetchEntries() {
    setLoading(true)
    setError('')
    try {
      const res = await fetch('/api/journal', {
        credentials: 'same-origin',
        headers: journalClientHeaders(todayKey()),
      })
      if (!res.ok) {
        const payload = await res.json().catch(() => ({}))
        throw new Error(payload.error || 'Unable to load journal entries.')
      }
      setEntries(await res.json())
    } catch (err) {
      setError(err.message || 'Unable to load journal entries.')
      setEntries([])
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setToday(todayKey())
    try {
      const dismissed =
        localStorage.getItem(PRIVACY_KEY) || localStorage.getItem(PRIVACY_KEY_LEGACY)
      if (!dismissed) setShowPrivacy(true)
    } catch {
      /* ignore */
    }
    fetchEntries()
  }, [])

  useEffect(() => {
    const media = window.matchMedia('(min-width: 768px)')
    const apply = () => setDesktopLayout(media.matches)
    apply()
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [])

  useEffect(() => {
    const syncToday = () => {
      const next = todayKey()
      setToday((prev) => (prev === next ? prev : next))
    }
    const id = window.setInterval(syncToday, 60_000)
    const onVisible = () => {
      if (document.visibilityState === 'visible') syncToday()
    }
    document.addEventListener('visibilitychange', onVisible)
    return () => {
      window.clearInterval(id)
      document.removeEventListener('visibilitychange', onVisible)
    }
  }, [])

  const entryMap = useMemo(() => groupEntriesByDate(entries), [entries])

  useTopProgress(loading)

  function dismissPrivacy() {
    try {
      localStorage.setItem(PRIVACY_KEY, '1')
    } catch {
      /* ignore */
    }
    setShowPrivacy(false)
  }

  function openEntry(dateKey) {
    const entry = entryMap.get(dateKey)
    if (!entry) return
    setViewing({
      id: entry.id,
      date: dateKey,
      body: entry.content,
    })
    setNotice('')
    setPendingDeleteId(null)
  }

  async function confirmDelete(entryId) {
    if (!entryId) return
    if (pendingDeleteId !== entryId) {
      setPendingDeleteId(entryId)
      return
    }
    setDeleting(true)
    setError('')
    try {
      const res = await fetch(`/api/journal/${entryId}`, {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: journalClientHeaders(todayKey()),
      })
      const payload = await res.json().catch(() => ({}))
      if (!res.ok) throw new Error(payload.error || 'Could not remove this page. Try again.')
      setPendingDeleteId(null)
      if (viewing && Number(viewing.id) === Number(entryId)) setViewing(null)
      if (mobileSheetDate && Number(entryMap.get(mobileSheetDate)?.id) === Number(entryId)) {
        setMobileSheetDate(null)
      }
      await fetchEntries()
    } catch (err) {
      setError(err.message || 'Could not remove this page. Try again.')
    } finally {
      setDeleting(false)
    }
  }

  function syncMobileSheet(dateKey) {
    if (!isMobileJournalViewport()) {
      setMobileSheetDate(null)
      return
    }
    setMobileSheetDate(dateKey)
  }

  function closeMobileSheet() {
    setMobileSheetDate(null)
    setViewing(null)
  }

  function handleCalendarSelect(dateKey) {
    const currentToday = todayKey()
    if (today !== currentToday) setToday(currentToday)

    setNotice('')
    setError('')
    setPendingDeleteId(null)

    if (isFutureDate(dateKey, currentToday)) {
      setViewing(null)
      setNotice(MSG_FUTURE)
      syncMobileSheet(null)
      return
    }

    if (entryMap.has(dateKey)) {
      openEntry(dateKey)
      syncMobileSheet(dateKey)
      return
    }

    setViewing(null)
    setNotice(MSG_EMPTY_DAY)
    syncMobileSheet(null)
  }

  const mobileSheetBody = mobileSheetDate ? entryMap.get(mobileSheetDate)?.content : null
  const mobileSheetId = mobileSheetDate ? entryMap.get(mobileSheetDate)?.id : null

  if (loading) {
    return <ParleRouteShell message="Opening past writing…" />
  }

  return (
    <div className="haven-journal space-y-7">
      <HavenPageTopbar label="Past writing" backHref="/chapters" />

      <header className="haven-journal__intro rise">
        <p className="text-[11px] uppercase tracking-[0.24em] text-muted-foreground">Past writing</p>
        <h1 className="mt-2 text-3xl md:text-4xl text-foreground">
          Pages you already wrote, <span className="italic text-clay">kept privately.</span>
        </h1>
        <p className="mt-3 max-w-xl text-muted-foreground text-sm leading-relaxed">
          Conventional journaling is no longer the active Parlé experience. These pages remain encrypted
          to your account. You can read or delete them.{' '}
          <Link href="/chapters" className="underline underline-offset-4">
            Return to Chapters
          </Link>
          .
        </p>
        <p className="mt-3 max-w-xl text-muted-foreground text-sm leading-relaxed">{PRIVACY_COPY}</p>
      </header>

      <p className="haven-journal__mobile-hint text-sm text-muted-foreground leading-relaxed">
        Tap a day to read a written page. {PRIVACY_COPY}
      </p>

      {error ? (
        <div className="paper p-4 text-sm text-destructive" role="alert">
          {error}
        </div>
      ) : null}

      {notice ? (
        <div className="paper p-4 text-sm text-muted-foreground" role="status">
          {notice}
        </div>
      ) : null}

      {entries.length === 0 ? (
        <div className="paper p-6 text-sm text-muted-foreground">
          There are no written pages on this account.{' '}
          <Link href="/chapters" className="underline underline-offset-4">
            Open Chapters
          </Link>
        </div>
      ) : null}

      <div className="haven-journal__layout grid md:grid-cols-[1fr_1.05fr] gap-6 items-start">
        <div className="haven-journal__calendar relative">
          <WallCalendar today={today} entryMap={entryMap} onSelect={handleCalendarSelect} />
          {viewing && desktopLayout ? (
            <div className="haven-journal__locked-desktop">
              <LockedEntryPanel
                dateKey={viewing.date}
                body={viewing.body}
                onClose={() => {
                  setViewing(null)
                  setPendingDeleteId(null)
                }}
                pendingDelete={pendingDeleteId === viewing.id}
                onDelete={() => confirmDelete(viewing.id)}
                onCancelDelete={() => setPendingDeleteId(null)}
                deleting={deleting}
              />
            </div>
          ) : null}
        </div>

        <div className="haven-journal__desktop-editor paper rise rise-2 p-6 md:p-8 relative">
          <div>
            <p className="text-[11px] uppercase tracking-[0.24em] text-clay">Archive</p>
            <h2 className="font-serif text-2xl text-foreground mt-1">
              {today ? formatJournalDate(today) : '\u00A0'}
            </h2>
          </div>
          <p className="mt-5 text-sm text-muted-foreground leading-relaxed">
            Select a marked day to read a page. New writing is no longer offered here.
          </p>
        </div>
      </div>

      {mobileSheetDate ? (
        <div className="haven-journal__mobile-sheet">
          <HavenModal onClose={closeMobileSheet} labelledBy="haven-journal-mobile-title">
            <div className="haven-journal__mobile-sheet-inner">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <p className="text-[11px] uppercase tracking-[0.24em] text-clay flex items-center gap-2">
                    <Lock size={11} strokeWidth={2} aria-hidden />
                    Written page
                  </p>
                  <h2 id="haven-journal-mobile-title" className="font-serif text-2xl text-foreground mt-1">
                    {formatJournalDate(mobileSheetDate)}
                  </h2>
                </div>
                <button
                  type="button"
                  onClick={closeMobileSheet}
                  className="haven-journal__mobile-sheet-close h-9 w-9 shrink-0 grid place-items-center rounded-full text-muted-foreground"
                  aria-label="Close"
                >
                  <X size={16} />
                </button>
              </div>

              <p className="mt-5 text-[15px] leading-7 text-foreground whitespace-pre-wrap">{mobileSheetBody}</p>
              {mobileSheetId ? (
                pendingDeleteId === mobileSheetId ? (
                  <div className="haven-journal__delete-confirm mt-5">
                    <p className="text-sm">Remove this page from your Historical Journal? Backups or host copies, if any, are outside that deletion.</p>
                    <div className="mt-2 flex flex-wrap gap-2">
                      <button
                        type="button"
                        onClick={() => confirmDelete(mobileSheetId)}
                        disabled={deleting}
                        className="px-4 h-10 rounded-xl bg-primary text-primary-foreground text-sm"
                      >
                        {deleting ? 'Removing…' : 'Remove'}
                      </button>
                      <button type="button" onClick={() => setPendingDeleteId(null)} className="px-4 h-10 rounded-xl border border-border text-sm">
                        Keep
                      </button>
                    </div>
                  </div>
                ) : (
                  <button
                    type="button"
                    className="mt-5 text-sm text-muted-foreground underline underline-offset-4"
                    onClick={() => confirmDelete(mobileSheetId)}
                  >
                    Remove this page
                  </button>
                )
              ) : null}
            </div>
          </HavenModal>
        </div>
      ) : null}

      {showPrivacy && (
        <HavenModal onClose={dismissPrivacy} small labelledBy="haven-journal-privacy-title">
          <div className="flex items-start gap-4">
            <div className="h-11 w-11 shrink-0 rounded-2xl bg-secondary grid place-items-center text-clay">
              <ShieldCheck size={20} strokeWidth={1.7} />
            </div>
            <div>
              <h3 id="haven-journal-privacy-title" className="font-serif text-xl text-foreground">
                Your written pages stay private.
              </h3>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">{PRIVACY_COPY}</p>
              <p className="mt-3 text-sm text-muted-foreground leading-relaxed">
                You can read or delete historical pages. New recording lives in Chapters.
              </p>
              <div className="mt-5 flex justify-end">
                <button
                  type="button"
                  onClick={dismissPrivacy}
                  className="px-5 h-10 rounded-xl bg-primary text-primary-foreground text-sm hover:opacity-90"
                >
                  I understand
                </button>
              </div>
            </div>
          </div>
        </HavenModal>
      )}
    </div>
  )
}

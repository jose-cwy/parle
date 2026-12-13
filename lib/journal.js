import { formatLocalDateKey, parseCalendarDate } from './haven/dates.js'

/**
 * Authoritative calendar identity is `entry_date` (YYYY-MM-DD).
 * `created_at` is an audit timestamp only and must not block another day's page.
 * Legacy rows without entry_date fall back to the local created_at date.
 */
export function calendarDateKeyFromEntry(entry) {
  const fromEntry = entry?.entry_date ? parseCalendarDate(entry.entry_date) : null
  if (fromEntry) return fromEntry
  const fromCreated = entry?.created_at ? formatLocalDateKey(entry.created_at) : null
  return fromCreated
}

export function entryDateKeyFromRow(row) {
  return calendarDateKeyFromEntry(row)
}

export function isRowEditableOnClient(row, clientToday) {
  const stored = entryDateKeyFromRow(row)
  return Boolean(stored && stored === clientToday)
}

export {
  todayKey as getTodayDateKey,
  dateKeyOf as getDateKey,
  todayKey,
  isToday,
  isPastDate,
  isFutureDate,
  isEditableDate,
} from './haven/dates.js'

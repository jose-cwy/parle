import { todayKey } from './haven/dates.js'

const HEADER = 'x-client-date'
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const MAX_DAY_SKEW = 1

function utcDay(dateKey) {
  const [y, m, d] = String(dateKey).split('-').map(Number)
  return Date.UTC(y, m - 1, d)
}

function daySkew(a, b) {
  return Math.round((utcDay(a) - utcDay(b)) / 86400000)
}

function isCalendarDate(value) {
  if (typeof value !== 'string' || !DATE_RE.test(value.trim())) return false
  const key = value.trim()
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d))
  return dt.getUTCFullYear() === y && dt.getUTCMonth() + 1 === m && dt.getUTCDate() === d
}

/**
 * Resolve the account's "today" for journal writes.
 * Client `X-Client-Date` is accepted only when it is a real YYYY-MM-DD and within
 * one calendar day of the server's local today (timezone / midnight skew).
 * Malformed or far-away values fall back to the server local date and are not stored.
 */
function resolveJournalToday(req, serverToday = todayKey()) {
  const raw = req?.headers?.[HEADER] ?? req?.headers?.[HEADER.toUpperCase()]
  const value = Array.isArray(raw) ? raw[0] : raw
  const candidate = typeof value === 'string' ? value.trim() : ''
  if (!isCalendarDate(candidate)) {
    return { today: serverToday, source: 'server', acceptedClient: false }
  }
  if (Math.abs(daySkew(candidate, serverToday)) > MAX_DAY_SKEW) {
    return { today: serverToday, source: 'server', acceptedClient: false }
  }
  return { today: candidate, source: 'client', acceptedClient: true }
}

function getClientTodayFromReq(req) {
  return resolveJournalToday(req).today
}

function journalClientHeaders(clientToday = todayKey()) {
  return { 'X-Client-Date': clientToday }
}

export {
  HEADER,
  MAX_DAY_SKEW,
  isCalendarDate,
  resolveJournalToday,
  getClientTodayFromReq,
  journalClientHeaders,
}

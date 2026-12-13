import test from 'node:test'
import assert from 'node:assert/strict'
import { calendarDateKeyFromEntry, isRowEditableOnClient } from '../../lib/journal.js'
import { resolveJournalToday, isCalendarDate } from '../../lib/journalClientDate.js'

test('entry_date is the only calendar identity when present', () => {
  const historicalCreatedToday = {
    entry_date: '2026-12-11',
    created_at: '2026-12-13T03:04:47.500Z',
  }
  assert.equal(calendarDateKeyFromEntry(historicalCreatedToday), '2026-12-11')
  assert.equal(isRowEditableOnClient(historicalCreatedToday, '2026-12-13'), false)
  assert.equal(isRowEditableOnClient(historicalCreatedToday, '2026-12-11'), true)
  assert.equal(isRowEditableOnClient({ entry_date: '2026-12-13' }, '2026-12-13'), true)
})

test('legacy one-day created_at drift is not rewritten onto entry_date', () => {
  const drifted = { entry_date: '2026-12-12', created_at: '2026-12-13T02:00:00.000Z' }
  assert.equal(calendarDateKeyFromEntry(drifted), '2026-12-12')
  assert.equal(isRowEditableOnClient(drifted, '2026-12-13'), false)
})

test('client date validation accepts nearby timezone days and rejects junk', () => {
  assert.equal(isCalendarDate('2026-12-13'), true)
  assert.equal(isCalendarDate('2026-13-40'), false)
  assert.equal(isCalendarDate('tomorrow'), false)
  const server = '2026-12-13'
  const req = (value) => ({ headers: { 'x-client-date': value } })
  assert.equal(resolveJournalToday(req('2026-12-13'), server).today, '2026-12-13')
  assert.equal(resolveJournalToday(req('2026-12-12'), server).acceptedClient, true)
  assert.equal(resolveJournalToday(req('2026-12-14'), server).acceptedClient, true)
  assert.equal(resolveJournalToday(req('2026-12-01'), server).today, server)
  assert.equal(resolveJournalToday(req('not-a-date'), server).today, server)
  assert.equal(resolveJournalToday({ headers: {} }, server).today, server)
})

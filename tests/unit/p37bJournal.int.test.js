const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

test('P3.7b journal date identity, concurrent today, and owned deletion', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37b-synthetic-jwt-secret'

  t.after(async () => {
    try {
      require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const journal = require('../../lib/journalDb')
  const { isRowEditableOnClient } = await import('../../lib/journal.js')
  const hash = await bcrypt.hash('TestPassword123!', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37ba@parle.test', $1, 'p37ba', TRUE, TRUE, FALSE, now()) RETURNING id`,
      [hash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37bb@parle.test', $1, 'p37bb', TRUE, TRUE, FALSE, now()) RETURNING id`,
      [hash],
    )
  ).rows[0]

  const historical = await journal.createJournalEntry(userA.id, 'Historical page kept as 11 Dec.', '2026-12-11')
  await db.query('UPDATE diary SET created_at = $1 WHERE id = $2', ['2026-12-13T03:04:47.500Z', historical.id])

  const todayBlock = await journal.findEntryForDate(userA.id, '2026-12-13')
  assert.equal(todayBlock, null)

  const today = await journal.createJournalEntry(userA.id, 'Today first save.', '2026-12-13')
  assert.notEqual(today.id, historical.id)
  assert.equal(today.entry_date, '2026-12-13')

  const again = await journal.createJournalEntry(userA.id, 'Today edited.', '2026-12-13')
  assert.equal(again.id, today.id)
  assert.equal(again.content, 'Today edited.')
  assert.equal(again.entry_date, '2026-12-13')

  const listed = await journal.listJournalEntries(userA.id)
  assert.equal(listed.filter((row) => row.entry_date === '2026-12-11').length, 1)
  assert.equal(listed.find((row) => row.entry_date === '2026-12-11').content, 'Historical page kept as 11 Dec.')
  assert.equal(listed.find((row) => row.entry_date === '2026-12-13').content, 'Today edited.')

  const stored = await db.query(`SELECT content, to_char(entry_date, 'YYYY-MM-DD') AS d FROM diary WHERE id = $1`, [today.id])
  assert.match(String(stored.rows[0].content), /^enc:v1:/)
  assert.equal(stored.rows[0].d, '2026-12-13')

  const histRow = listed.find((row) => row.id === historical.id)
  assert.equal(isRowEditableOnClient(histRow, '2026-12-13'), false)

  const stolen = await journal.deleteJournalEntry(historical.id, userB.id)
  assert.equal(stolen, false)
  assert.equal(Boolean(await journal.getJournalEntryById(historical.id)), true)

  const removedHist = await journal.deleteJournalEntry(historical.id, userA.id)
  assert.equal(removedHist, true)
  assert.equal(await journal.getJournalEntryById(historical.id), null)
  assert.equal(Boolean(await journal.getJournalEntryById(today.id)), true)

  const [first, second] = await Promise.all([
    journal.createJournalEntry(userA.id, 'concurrent A', '2026-12-12'),
    journal.createJournalEntry(userA.id, 'concurrent B', '2026-12-12'),
  ])
  assert.equal(first.id, second.id)
  const day12 = await journal.findEntryForDate(userA.id, '2026-12-12')
  assert.equal(day12.id, first.id)
  const afterConcurrent = await journal.listJournalEntries(userA.id)
  assert.equal(afterConcurrent.filter((row) => row.entry_date === '2026-12-12').length, 1)
})

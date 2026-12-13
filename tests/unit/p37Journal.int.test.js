const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

test('P3.7 journal encrypts at rest, isolates accounts, and cascades on user delete', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37-synthetic-jwt-secret'

  t.after(async () => {
    try {
      const db = require('../../lib/db')
      await db.pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const journal = require('../../lib/journalDb')
  const hash = await bcrypt.hash('TestPassword123!', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37a@parle.test', $1, 'p37a', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [hash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37b@parle.test', $1, 'p37b', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [hash],
    )
  ).rows[0]

  const plaintext = 'Synthetic: I wish I could say I am allowed to leave.'
  const created = await journal.createJournalEntry(userA.id, plaintext, '2026-12-13')
  const listedA = await journal.listJournalEntries(userA.id)
  assert.equal(listedA.some((row) => row.content === plaintext), true)

  const stored = await db.query('SELECT content FROM diary WHERE id = $1', [created.id])
  assert.notEqual(stored.rows[0].content, plaintext)
  assert.match(String(stored.rows[0].content), /^enc:v1:/)

  const listedB = await journal.listJournalEntries(userB.id)
  assert.equal(listedB.some((row) => row.id === created.id), false)

  const stolen = await journal.updateJournalEntry(created.id, userB.id, 'stolen text')
  assert.equal(stolen, undefined)
  const stillA = await journal.getJournalEntryById(created.id)
  assert.equal(stillA.content, plaintext)

  await journal.deleteJournalEntry(created.id, userB.id)
  const afterStealDelete = await journal.getJournalEntryById(created.id)
  assert.equal(afterStealDelete.content, plaintext)

  await journal.deleteJournalEntry(created.id, userA.id)
  assert.equal(await journal.getJournalEntryById(created.id), null)

  const keep = await journal.createJournalEntry(userA.id, 'second page', '2026-12-12')
  await db.query('DELETE FROM users WHERE id = $1', [userA.id])
  const gone = await db.query('SELECT 1 FROM diary WHERE id = $1', [keep.id])
  assert.equal(gone.rows.length, 0)
  const bStill = await db.query('SELECT id FROM users WHERE id = $1', [userB.id])
  assert.equal(bStill.rows.length, 1)
})

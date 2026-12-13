const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

test('P3.6 authenticated Moments encrypt, dedupe, and isolate by account', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p36-synthetic-jwt-secret'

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
  const moments = require('../../lib/parle/momentsDb')
  const passwordHash = await bcrypt.hash('TestPassword123!', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p36a@parle.test', $1, 'p36a', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p36b@parle.test', $1, 'p36b', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]

  const plaintext = 'You can miss someone and still keep the boundary you named.'
  const first = await moments.createMoment(userA.id, {
    text: plaintext,
    conversationId: null,
    source: 'response',
  })
  const again = await moments.createMoment(userA.id, {
    text: plaintext,
    conversationId: null,
    source: 'response',
  })
  assert.equal(again.id, first.id)
  const listedA = await moments.listMoments(userA.id)
  assert.equal(listedA.filter((row) => row.text === plaintext).length, 1)

  const stored = await db.query('SELECT text_enc FROM parle_moments WHERE id = $1', [first.id])
  assert.notEqual(stored.rows[0].text_enc, plaintext)
  assert.match(String(stored.rows[0].text_enc), /:/)

  const listedB = await moments.listMoments(userB.id)
  assert.equal(listedB.some((row) => row.id === first.id), false)

  const deleted = await moments.deleteMoment(userB.id, first.id)
  assert.equal(deleted, false)
  const stillThere = await moments.listMoments(userA.id)
  assert.equal(stillThere.some((row) => row.id === first.id), true)

  const ok = await moments.deleteMoment(userA.id, first.id)
  assert.equal(ok, true)
  assert.equal((await moments.listMoments(userA.id)).some((row) => row.id === first.id), false)

  const { persistGuestConversationsImport } = require('../../lib/parle/guestImport')
  await assert.rejects(
    () => persistGuestConversationsImport(userA.id, { moments: [{ id: 'g1', text: 'imported line' }] }),
    (error) => error.statusCode === 400 && error.body?.error === 'consent_required',
  )
  const payload = {
    consent: true,
    conversations: [],
    moments: [{ id: 'g1', text: 'Imported: keep the boundary.', source: 'response' }],
  }
  const imported = await persistGuestConversationsImport(userA.id, payload)
  assert.equal(imported.importedMoments, 1)
  const repeated = await persistGuestConversationsImport(userA.id, payload)
  assert.equal(repeated.importedMoments, 0)
  const afterImport = await moments.listMoments(userA.id)
  assert.equal(afterImport.filter((row) => row.text === 'Imported: keep the boundary.').length, 1)
})

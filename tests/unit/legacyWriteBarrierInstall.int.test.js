const test = require('node:test')
const { after } = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()
if (process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../../lib/db')
const { insertChatMessage, listChatMessages } = require('../../lib/chatMemoryDb')
const { planGuestImport } = require('../../lib/parle/guestImport')
const {
  WRITE_UNAVAILABLE,
  setLegacyWriteBarrier,
  readLegacyWriteStatus,
  withLegacyMutation,
} = require('../../lib/parle/legacyWriteBarrier')
const { v2WritesAllowed } = require('../../lib/parle/v2Rollout')
const { CURRENT_REHEARSAL_BRANCH: REHEARSAL_BRANCH } = require('../../scripts/rehearsalEnv')

const STAMP = Date.now()

async function createSynthUser(label) {
  const email = `v2-guard-prep-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('v2-guard-prep', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

test('rehearsal 0011/0012 stay unfrozen and preserve legacy writes', async (t) => {
  const ident = await db.query(`
    SELECT current_setting('neon.branch_id', true) AS branch_id
  `)
  if (ident.rows[0]?.branch_id !== REHEARSAL_BRANCH) {
    t.skip(`not rehearsal branch ${REHEARSAL_BRANCH}`)
    return
  }

  const ledger = await db.query(
    `SELECT version, status FROM schema_migrations
     WHERE version IN ('0011_legacy_write_barrier.sql', '0012_chat_memory_write_guard.sql')
     ORDER BY version`,
  )
  assert.deepEqual(
    ledger.rows.map((row) => `${row.version}:${row.status}`),
    ['0011_legacy_write_barrier.sql:applied', '0012_chat_memory_write_guard.sql:applied'],
  )

  await setLegacyWriteBarrier({ frozen: false, reason: 'guard-prep-live' })
  try {
    const status = await readLegacyWriteStatus()
    assert.equal(status.writable, true)
    assert.equal(status.frozen, false)
    assert.equal(status.source, 'db')
    assert.equal(await v2WritesAllowed(), false)

    const wrapsBefore = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM user_chat_migration) AS wraps,
        (SELECT COUNT(*)::int FROM conversation_legacy_map) AS maps
    `)

    const sender = await createSynthUser('send')
    const importer = await createSynthUser('import')
    const clearer = await createSynthUser('clear')

    await insertChatMessage(sender, 'user', 'guard-prep-send')
    const history = await listChatMessages(sender, { limit: 10 })
    assert.equal(history.length, 1)
    assert.equal(history[0].text, 'guard-prep-send')

    const plan = planGuestImport(0, [
      { role: 'user', text: 'guard-prep-import', createdAt: new Date().toISOString() },
    ])
    assert.equal(plan.skip, false)
    for (const row of plan.messages) {
      await insertChatMessage(importer, row.role, row.text, row.createdAt)
    }
    assert.equal((await listChatMessages(importer, { limit: 10 })).length, 1)

    await insertChatMessage(clearer, 'user', 'guard-prep-clear-src')
    await withLegacyMutation((client) =>
      client.query('DELETE FROM chat_memory WHERE user_id=$1', [clearer]),
    )
    assert.equal((await listChatMessages(clearer, { limit: 10 })).length, 0)

    await setLegacyWriteBarrier({ frozen: true, reason: 'guard-prep-freeze' })
    await assert.rejects(
      insertChatMessage(sender, 'user', 'must-not-land'),
      (error) => error.statusCode === 503 && error.body.error === WRITE_UNAVAILABLE,
    )
    await assert.rejects(
      db.query(
        `INSERT INTO chat_memory (user_id, role, text, created_at) VALUES ($1, 'user', 'raw-blocked', now())`,
        [sender],
      ),
      (error) => error.code === 'P0001',
    )
    assert.equal((await listChatMessages(sender, { limit: 10 })).length, 1)
    assert.equal((await readLegacyWriteStatus()).writable, false)

    await setLegacyWriteBarrier({ frozen: false, reason: 'guard-prep-unfreeze' })
    const after = await insertChatMessage(sender, 'assistant', 'guard-prep-after-unfreeze')
    assert.ok(after?.id)
    assert.equal((await listChatMessages(sender, { limit: 10 })).length, 2)
    assert.equal((await readLegacyWriteStatus()).writable, true)
    const wrapsAfter = await db.query(`
      SELECT
        (SELECT COUNT(*)::int FROM user_chat_migration) AS wraps,
        (SELECT COUNT(*)::int FROM conversation_legacy_map) AS maps
    `)
    assert.deepEqual(wrapsAfter.rows[0], wrapsBefore.rows[0])
  } finally {
    await setLegacyWriteBarrier({ frozen: false, reason: 'test-cleanup' }).catch(() => {})
  }
})

after(async () => {
  await db.pool.end().catch(() => {})
})

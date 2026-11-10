const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()
if (process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../../lib/db')
const { insertChatMessage } = require('../../lib/chatMemoryDb')
const { wrapAfterFreeze } = require('../helpers/frozenWrap')
const { reconcileUserLegacyWrap } = require('../../lib/parle/legacyWrapCopy')
const { legacyHistoryReadyForUi, setV2Rollout, v2WritesAllowed } = require('../../lib/parle/v2Rollout')
const { setLegacyWriteBarrier, readLegacyWriteStatus } = require('../../lib/parle/legacyWriteBarrier')
const { createConversation } = require('../../lib/parle/conversations')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID } = require('../../scripts/rehearsalEnv')

const STAMP = Date.now()

async function createSynth(label) {
  const email = `wrap-clean-ready-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('wrap-clean-ready', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

test('isolated synthetic owners fully reconcile while dirty rehearsal stays unready', async (t) => {
  const ident = await db.query(`SELECT current_setting('neon.branch_id', true) AS branch_id`)
  assert.notEqual(ident.rows[0].branch_id, PRIMARY_BRANCH_ID)
  assert.equal(ident.rows[0].branch_id, CURRENT_REHEARSAL_BRANCH)

  const a = await createSynth('a')
  const b = await createSynth('b')
  t.after(async () => {
    await setLegacyWriteBarrier({ frozen: false, reason: 'clean-ready-reset' }).catch(() => {})
    await setV2Rollout({ writes: false, ui: false, reason: 'clean-ready-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[a, b]])
  })

  await insertChatMessage(a, 'user', 'clean-ready-a')
  await insertChatMessage(b, 'user', 'clean-ready-b1')
  await insertChatMessage(b, 'assistant', 'clean-ready-b2')

  const wrapA = await wrapAfterFreeze(a)
  const wrapB = await wrapAfterFreeze(b)
  assert.equal(wrapA.complete, true)
  assert.equal(wrapA.state, 'migrated')
  assert.equal(wrapA.extraDestCount, 0)
  assert.equal(wrapB.complete, true)
  assert.equal(wrapB.state, 'migrated')
  assert.equal(wrapB.extraDestCount, 0)
  assert.equal((await reconcileUserLegacyWrap(a)).extraDestCount, 0)
  assert.equal((await reconcileUserLegacyWrap(b)).extraDestCount, 0)

  const scoped = await legacyHistoryReadyForUi((text, params) => db.query(text, params), {
    ownerIds: [a, b],
  })
  assert.equal(scoped, true)

  const dirty = await legacyHistoryReadyForUi((text, params) => db.query(text, params))
  assert.equal(dirty, false)

  await setLegacyWriteBarrier({ frozen: true, reason: 'clean-ready-v2' })
  await setV2Rollout({ writes: true, ui: true, reason: 'clean-ready-v2' })
  process.env.PARLE_V2_WRITES = '1'
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  const live = await createConversation(a, { origin: 'live' })
  assert.ok(live.id)
  const barrier = await readLegacyWriteStatus()
  assert.equal(barrier.frozen, true)
})

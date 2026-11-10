const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

process.env.REHEARSAL_DATABASE_URL = ''
loadEnvLocal()

const RUN = process.env.PARLE_SYNTHETIC_LOCAL === '1'
const {
  SYNTHETIC_LOCAL_BRANCH_ID,
  PRIMARY_BRANCH_ID,
} = require('../../scripts/rehearsalEnv')

const STAMP = Date.now()

async function createSynth(db, label) {
  const email = `synth-cutover-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('synth-pass', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

test('synthetic-only cluster reaches global historyReady and fails closed on one corrupt owner', {
  skip: !RUN,
}, async (t) => {
  const db = require('../../lib/db')
  const { insertChatMessage, listChatMessages } = require('../../lib/chatMemoryDb')
  const { wrapUserLegacyTimeline, EXTRA_DESTINATION_ROWS } = require('../../lib/parle/legacyWrapCopy')
  const { setLegacyWriteBarrier, readLegacyWriteStatus } = require('../../lib/parle/legacyWriteBarrier')
  const {
    legacyHistoryReadyForUi,
    setV2Rollout,
    v2WritesAllowed,
    v2UiAllowed,
  } = require('../../lib/parle/v2Rollout')
  const { getConversation, createConversation } = require('../../lib/parle/conversations')
  const { PREFIX } = require('../../lib/security/encryption')

  const ident = await db.query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  assert.equal(ident.rows[0].branch_id, SYNTHETIC_LOCAL_BRANCH_ID)
  assert.notEqual(ident.rows[0].branch_id, PRIMARY_BRANCH_ID)

  const a = await createSynth(db, 'a')
  const b = await createSynth(db, 'b')
  const empty = await createSynth(db, 'empty')
  const interrupted = await createSynth(db, 'interrupted')
  t.after(async () => {
    await setLegacyWriteBarrier({ frozen: false, reason: 'synth-reset' }).catch(() => {})
    await setV2Rollout({ writes: false, ui: false, reason: 'synth-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[a, b, empty, interrupted]])
  })

  await insertChatMessage(a, 'user', 'synth-owner-a-user')
  await insertChatMessage(a, 'assistant', 'synth-owner-a-assistant')
  await insertChatMessage(b, 'user', 'synth-owner-b-user')
  await insertChatMessage(interrupted, 'user', 'synth-interrupt-user')
  await insertChatMessage(interrupted, 'assistant', 'synth-interrupt-assistant')

  assert.equal((await listChatMessages(empty)).length, 0)
  assert.equal(await legacyHistoryReadyForUi((text, params) => db.query(text, params)), false)

  await setLegacyWriteBarrier({ frozen: true, reason: 'synth-freeze' })
  await assert.rejects(insertChatMessage(a, 'user', 'must-drain'))
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  const fail = await wrapUserLegacyTimeline(interrupted, {
    writesQuiesced: true,
    failBeforeCommit: true,
  }).catch((error) => error)
  assert.equal(String(fail.message || fail), 'injected_txn_failure')
  const mid = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [interrupted])
  assert.notEqual(mid.rows[0]?.state, 'migrated')
  assert.equal(await legacyHistoryReadyForUi((text, params) => db.query(text, params)), false)

  const wrapA = await wrapUserLegacyTimeline(a, { writesQuiesced: true })
  const wrapB = await wrapUserLegacyTimeline(b, { writesQuiesced: true })
  const wrapI = await wrapUserLegacyTimeline(interrupted, { writesQuiesced: true })
  assert.equal(wrapA.complete, true)
  assert.equal(wrapB.complete, true)
  assert.equal(wrapI.complete, true)
  assert.equal(wrapA.extraDestCount, 0)

  const ready = await legacyHistoryReadyForUi((text, params) => db.query(text, params))
  assert.equal(ready, true)

  const wrapRow = await db.query(
    `SELECT id FROM conversations WHERE user_id = $1 AND origin = 'legacy_timeline'`,
    [a],
  )
  const loaded = await getConversation(a, wrapRow.rows[0].id)
  assert.equal(loaded.conversation.readOnly, true)
  const texts = (loaded.messages || []).map((row) => String(row.text || ''))
  assert.equal(texts.includes('synth-owner-a-user'), true)
  assert.equal(texts.includes('synth-owner-a-assistant'), true)

  await setV2Rollout({ writes: true, ui: true, reason: 'synth-activate' })
  process.env.PARLE_V2_WRITES = '1'
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  assert.equal(await v2UiAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  const live = await createConversation(a, { origin: 'live' })
  assert.ok(live.id)
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  const seq = await db.query(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM conversation_messages WHERE conversation_id = $1`,
    [wrapRow.rows[0].id],
  )
  await db.query(
    `INSERT INTO conversation_messages
      (conversation_id, user_id, role, seq, text_enc, created_at)
     VALUES ($1, $2, 'user', $3, $4, now())`,
    [wrapRow.rows[0].id, a, seq.rows[0].seq, `${PREFIX}corrupt-extra`],
  )
  await assert.rejects(
    wrapUserLegacyTimeline(a, { writesQuiesced: true }),
    (error) => String(error.message || error) === EXTRA_DESTINATION_ROWS,
  )
  assert.equal(await legacyHistoryReadyForUi((text, params) => db.query(text, params)), false)
  assert.equal(await v2UiAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), false)
  assert.equal((await listChatMessages(a)).length, 2)
  assert.equal((await readLegacyWriteStatus()).frozen, true)
})

test('synthetic recovery keeps histories readable without unfreeze or destructive restore', {
  skip: !RUN,
}, async (t) => {
  const db = require('../../lib/db')
  const { insertChatMessage, listChatMessages } = require('../../lib/chatMemoryDb')
  const { wrapUserLegacyTimeline } = require('../../lib/parle/legacyWrapCopy')
  const { setLegacyWriteBarrier, readLegacyWriteStatus } = require('../../lib/parle/legacyWriteBarrier')
  const { setV2Rollout, v2WritesAllowed, v2UiAllowed, readV2Rollout } = require('../../lib/parle/v2Rollout')
  const { createConversation, getConversation } = require('../../lib/parle/conversations')

  const user = await createSynth(db, 'recovery')
  t.after(async () => {
    process.env.PARLE_V2_WRITES = ''
    await setV2Rollout({ writes: false, ui: false, reason: 'synth-recovery-reset' }).catch(() => {})
    await setLegacyWriteBarrier({ frozen: false, reason: 'synth-recovery-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [user])
  })

  await insertChatMessage(user, 'user', 'recovery-keep')
  await setLegacyWriteBarrier({ frozen: true, reason: 'synth-recovery-freeze' })
  const failed = await wrapUserLegacyTimeline(user, {
    writesQuiesced: true,
    failBeforeCommit: true,
  }).catch((error) => error)
  assert.equal(String(failed.message || failed), 'injected_txn_failure')
  assert.equal((await listChatMessages(user))[0].text, 'recovery-keep')
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  const done = await wrapUserLegacyTimeline(user, { writesQuiesced: true })
  assert.equal(done.complete, true)
  await setV2Rollout({ writes: false, ui: false, reason: 'synth-writes-still-off' })
  process.env.PARLE_V2_WRITES = '1'
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), false)

  await setV2Rollout({ writes: true, ui: false, reason: 'synth-writes-on-ui-off' })
  const partial = await readV2Rollout({ env: { ...process.env, PARLE_V2_WRITES: '1' } })
  assert.equal(partial.writes, true)
  assert.equal(partial.ui, false)
  const live = await createConversation(user, { origin: 'live' })
  assert.ok(live.id)

  await setV2Rollout({ writes: true, ui: true, reason: 'synth-ui-on' })
  assert.equal(await v2UiAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  await setV2Rollout({ writes: false, ui: false, reason: 'synth-ui-fail-after-persist' })
  process.env.PARLE_V2_WRITES = ''
  const afterDisable = await getConversation(user, live.id)
  assert.ok((afterDisable.conversation || afterDisable).id)
  assert.equal((await listChatMessages(user)).length, 1)
  assert.equal((await readLegacyWriteStatus()).frozen, true)
})

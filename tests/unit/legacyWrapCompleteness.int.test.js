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
const { PREFIX } = require('../../lib/security/encryption')
const {
  wrapUserLegacyTimeline,
  reconcileUserLegacyWrap,
  EXTRA_DESTINATION_ROWS,
} = require('../../lib/parle/legacyWrapCopy')
const { wrapAfterFreeze } = require('../helpers/frozenWrap')
const { legacyHistoryReadyForUi } = require('../../lib/parle/v2Rollout')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID } = require('../../scripts/rehearsalEnv')

const STAMP = Date.now()

async function createSynth(label) {
  const email = `wrap-complete-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('wrap-complete-pass', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

test('wrap completeness: clean, resume, extras, missing map, ciphertext, readiness', async (t) => {
  const ident = await db.query(`
    SELECT current_setting('neon.branch_id', true) AS branch_id
  `)
  assert.notEqual(ident.rows[0].branch_id, PRIMARY_BRANCH_ID)
  assert.equal(ident.rows[0].branch_id, CURRENT_REHEARSAL_BRANCH)

  const clean = await createSynth('clean')
  const interrupted = await createSynth('resume')
  const extras = await createSynth('extras')
  const missing = await createSynth('missing')
  const cipher = await createSynth('cipher')
  const users = [clean, interrupted, extras, missing, cipher]
  t.after(async () => {
    const { setLegacyWriteBarrier } = require('../../lib/parle/legacyWriteBarrier')
    await setLegacyWriteBarrier({ frozen: false, reason: 'wrap-complete-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [users])
  })

  await insertChatMessage(clean, 'user', 'clean-a')
  await insertChatMessage(clean, 'assistant', 'clean-b')
  const beforeClean = await db.query(
    `SELECT id, text, created_at FROM chat_memory WHERE user_id = $1 ORDER BY id`,
    [clean],
  )
  const cleanWrap = await wrapAfterFreeze(clean)
  assert.equal(cleanWrap.complete, true)
  assert.equal(cleanWrap.state, 'migrated')
  assert.equal(cleanWrap.extraDestCount, 0)
  const afterClean = await db.query(
    `SELECT id, text, created_at FROM chat_memory WHERE user_id = $1 ORDER BY id`,
    [clean],
  )
  assert.equal(afterClean.rows.length, beforeClean.rows.length)
  assert.equal(String(afterClean.rows[0].id), String(beforeClean.rows[0].id))
  assert.equal(afterClean.rows[0].text, beforeClean.rows[0].text)
  const cleanState = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [clean])
  assert.equal(cleanState.rows[0].state, 'migrated')

  await insertChatMessage(interrupted, 'user', 'resume-1')
  await insertChatMessage(interrupted, 'user', 'resume-2')
  const partial = await wrapAfterFreeze(interrupted, { batchSize: 1, maxBatches: 1 })
  assert.equal(partial.complete, false)
  assert.notEqual(partial.state, 'migrated')
  const mid = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [interrupted])
  assert.notEqual(mid.rows[0].state, 'migrated')
  const resumed = await wrapAfterFreeze(interrupted)
  assert.equal(resumed.complete, true)
  assert.equal(resumed.state, 'migrated')
  assert.equal(resumed.unmappedCount, 0)
  assert.equal(resumed.extraDestCount, 0)

  await insertChatMessage(extras, 'user', 'extra-src')
  const firstExtra = await wrapAfterFreeze(extras)
  assert.equal(firstExtra.complete, true)
  const wrapRow = await db.query(
    `SELECT id FROM conversations WHERE user_id = $1 AND origin = 'legacy_timeline'`,
    [extras],
  )
  const seq = await db.query(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM conversation_messages WHERE conversation_id = $1`,
    [wrapRow.rows[0].id],
  )
  await db.query(
    `INSERT INTO conversation_messages
      (conversation_id, user_id, role, seq, text_enc, created_at)
     VALUES ($1, $2, 'user', $3, $4, now())`,
    [wrapRow.rows[0].id, extras, seq.rows[0].seq, `${PREFIX}unexpected-extra`],
  )
  await assert.rejects(
    wrapAfterFreeze(extras),
    (error) => String(error.message || error) === EXTRA_DESTINATION_ROWS,
  )
  const extraState = await db.query(
    `SELECT state, error FROM user_chat_migration WHERE user_id = $1`,
    [extras],
  )
  assert.notEqual(extraState.rows[0].state, 'migrated')
  assert.match(String(extraState.rows[0].error || ''), /extra_destination_rows/)
  const extraRec = await reconcileUserLegacyWrap(extras)
  assert.equal(extraRec.complete, false)
  assert.ok(extraRec.extraDestCount >= 1)
  const extraSrc = await db.query(`SELECT COUNT(*)::int AS n FROM chat_memory WHERE user_id = $1`, [extras])
  assert.equal(extraSrc.rows[0].n, 1)

  await insertChatMessage(missing, 'user', 'map-src-a')
  await insertChatMessage(missing, 'user', 'map-src-b')
  const mapped = await wrapAfterFreeze(missing)
  assert.equal(mapped.complete, true)
  await db.query(`DELETE FROM conversation_legacy_map WHERE user_id = $1`, [missing])
  const missingRec = await reconcileUserLegacyWrap(missing)
  assert.equal(missingRec.complete, false)
  assert.ok(missingRec.unmappedCount >= 1)
  await assert.rejects(wrapAfterFreeze(missing), (error) => String(error.message || error) === EXTRA_DESTINATION_ROWS)
  const missingState = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [missing])
  assert.notEqual(missingState.rows[0].state, 'migrated')

  await insertChatMessage(cipher, 'user', 'cipher-src')
  const cipherWrap = await wrapAfterFreeze(cipher)
  assert.equal(cipherWrap.complete, true)
  await db.query(
    `UPDATE conversation_messages dest
        SET text_enc = $2
       FROM conversation_legacy_map map
      WHERE map.conversation_message_id = dest.id AND map.user_id = $1`,
    [cipher, `${PREFIX}tampered`],
  )
  const cipherRec = await reconcileUserLegacyWrap(cipher)
  assert.equal(cipherRec.complete, false)
  assert.ok(cipherRec.ciphertextMatchCount < cipherRec.sourceCount)
  await assert.rejects(wrapAfterFreeze(cipher))
  const cipherState = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [cipher])
  assert.notEqual(cipherState.rows[0].state, 'migrated')

  const ready = await legacyHistoryReadyForUi((text, params) => db.query(text, params))
  assert.equal(ready, false)

  const extrasStill = await db.query(
    `SELECT COUNT(*)::int AS n
     FROM conversation_messages cm
     JOIN conversations c ON c.id = cm.conversation_id
     WHERE c.user_id = $1 AND c.origin = 'legacy_timeline'
       AND NOT EXISTS (
         SELECT 1 FROM conversation_legacy_map map WHERE map.conversation_message_id = cm.id
       )`,
    [extras],
  )
  assert.ok(extrasStill.rows[0].n >= 1)
})

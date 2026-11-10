const test = require('node:test')
const assert = require('node:assert/strict')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()
if (process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../../lib/db')
const { insertChatMessage, listChatMessages } = require('../../lib/chatMemoryDb')
const { persistGuestImportToV2, GUEST_IMPORT_KEY } = require('../../lib/parle/guestImport')
const { v2WritesAllowed, setV2Rollout, readV2Rollout } = require('../../lib/parle/v2Rollout')
const { setLegacyWriteBarrier, readLegacyWriteStatus } = require('../../lib/parle/legacyWriteBarrier')
const { wrapUserLegacyTimeline } = require('../../lib/parle/legacyWrapCopy')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID } = require('../../scripts/rehearsalEnv')
const { wrapAfterFreeze } = require('../helpers/frozenWrap')
const { WRITE_UNAVAILABLE } = require('../../lib/parle/legacyWriteBarrier')

const STAMP = Date.now()

async function createSynth(label) {
  const email = `cutover-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('cutover-pass', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

test('cutover candidate: rollout, guest import, freeze wrap, interrupted send', async (t) => {
  const ident = await db.query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  if (ident.rows[0].branch_id !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error('expected rehearsal')
  }
  assert.notEqual(ident.rows[0].branch_id, PRIMARY_BRANCH_ID)

  const table = await db.query(`SELECT to_regclass('public.parle_v2_rollout') AS name`)
  assert.ok(table.rows[0].name, '0013 must be applied on rehearsal')

  await setV2Rollout({ writes: false, ui: false, reason: 'cutover-test-off' })
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), false)
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)

  await setV2Rollout({ writes: true, ui: false, reason: 'cutover-test-partial' })
  const partial = await readV2Rollout({ env: { ...process.env, PARLE_V2_WRITES: '1' } })
  assert.equal(partial.writes, true)
  assert.equal(partial.ui, false)
  assert.equal(partial.partial, true)

  await setV2Rollout({ writes: true, ui: true, reason: 'cutover-test-on' })
  process.env.PARLE_V2_WRITES = '1'
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)

  const guestUser = await createSynth('guest')
  const existing = await createSynth('existing')
  const stranger = await createSynth('stranger')
  t.after(async () => {
    process.env.PARLE_V2_WRITES = ''
    await setV2Rollout({ writes: false, ui: false, reason: 'cutover-test-reset' }).catch(() => {})
    await setLegacyWriteBarrier({ frozen: false, reason: 'cutover-test-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[guestUser, existing, stranger]])
  })

  await insertChatMessage(existing, 'user', 'already-here')
  const beforeExisting = await listChatMessages(existing)

  const first = await persistGuestImportToV2(guestUser, [
    { role: 'user', text: 'guest rain', at: Date.UTC(2024, 0, 1, 1) },
    { role: 'assistant', text: 'i hear you', at: Date.UTC(2024, 0, 1, 2) },
  ])
  assert.equal(first.ok, true)
  assert.equal(first.imported, 2)
  assert.equal(first.origin, 'guest_import')

  const retry = await persistGuestImportToV2(guestUser, [
    { role: 'user', text: 'guest rain', at: Date.UTC(2024, 0, 1, 1) },
    { role: 'assistant', text: 'i hear you', at: Date.UTC(2024, 0, 1, 2) },
  ])
  assert.equal(retry.conversationId, first.conversationId)
  assert.equal(retry.imported, 0)

  const catchUp = await persistGuestImportToV2(guestUser, [
    { role: 'user', text: 'guest rain', at: Date.UTC(2024, 0, 1, 1) },
    { role: 'assistant', text: 'i hear you', at: Date.UTC(2024, 0, 1, 2) },
    { role: 'user', text: 'still here', at: Date.UTC(2024, 0, 1, 3) },
  ])
  assert.equal(catchUp.conversationId, first.conversationId)
  assert.equal(catchUp.imported, 1)

  const guestMem = await listChatMessages(guestUser)
  assert.equal(guestMem.length, 0)

  const existingImport = await persistGuestImportToV2(existing, [
    { role: 'user', text: 'new guest after account', at: Date.now() },
  ])
  assert.equal(existingImport.origin, 'guest_import')
  const afterExisting = await listChatMessages(existing)
  assert.equal(afterExisting.length, beforeExisting.length)
  assert.equal(afterExisting[0].text, 'already-here')

  const stolen = await db.query(
    `SELECT COUNT(*)::int AS n FROM conversation_messages
     WHERE conversation_id = $1 AND user_id = $2`,
    [first.conversationId, stranger],
  )
  assert.equal(stolen.rows[0].n, 0)

  const keyed = await db.query(
    `SELECT origin FROM conversations WHERE id = $1 AND user_id = $2`,
    [first.conversationId, guestUser],
  )
  assert.equal(keyed.rows[0].origin, 'guest_import')
  assert.equal(GUEST_IMPORT_KEY, 'guest_import:v1')

  await assert.rejects(
    wrapUserLegacyTimeline(existing, { writesQuiesced: true }),
    /barrier is not frozen/,
  )

  const wrap = await wrapAfterFreeze(existing, { batchSize: 40 })
  assert.equal(wrap.complete, true)
  assert.equal(wrap.wrapOrigin, 'legacy_timeline')
  const wraps = await db.query(
    `SELECT origin FROM conversations WHERE user_id = $1 AND origin = 'legacy_timeline'`,
    [existing],
  )
  const guests = await db.query(
    `SELECT origin FROM conversations WHERE user_id = $1 AND origin = 'guest_import'`,
    [existing],
  )
  assert.equal(wraps.rows.length, 1)
  assert.equal(guests.rows.length, 1)

  const owner = await createSynth('interrupt')
  t.after(async () => {
    await db.query('DELETE FROM users WHERE id = $1', [owner])
  })
  await setLegacyWriteBarrier({ frozen: false, reason: 'interrupt-live' })
  const userRow = await insertChatMessage(owner, 'user', 'interrupt-user')
  assert.ok(userRow?.id)
  await setLegacyWriteBarrier({ frozen: true, reason: 'interrupt-freeze' })
  await assert.rejects(
    insertChatMessage(owner, 'assistant', 'interrupt-assistant-must-not-land'),
    (error) => error.statusCode === 503 && error.body.error === WRITE_UNAVAILABLE,
  )
  const listed = await listChatMessages(owner)
  assert.equal(listed.length, 1)
  assert.equal(listed[0].text, 'interrupt-user')
  const frozen = await readLegacyWriteStatus()
  assert.equal(frozen.frozen, true)
  await setLegacyWriteBarrier({ frozen: false, reason: 'interrupt-release' })
})

test('guest import during freeze with V2 off fails closed without chat_memory writes', async (t) => {
  const ident = await db.query(`SELECT current_setting('neon.branch_id', true) AS branch_id`)
  assert.equal(ident.rows[0].branch_id, CURRENT_REHEARSAL_BRANCH)
  const user = await createSynth('freeze-guest')
  t.after(async () => {
    process.env.PARLE_V2_WRITES = ''
    await setLegacyWriteBarrier({ frozen: false, reason: 'freeze-guest-reset' }).catch(() => {})
    await setV2Rollout({ writes: false, ui: false, reason: 'freeze-guest-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [user])
  })
  await setV2Rollout({ writes: false, ui: false, reason: 'freeze-guest-off' })
  process.env.PARLE_V2_WRITES = ''
  await setLegacyWriteBarrier({ frozen: true, reason: 'freeze-guest' })
  await assert.rejects(
    persistGuestImportToV2(user, [{ role: 'user', text: 'must stay in browser', at: Date.now() }]),
  )
  const { assertLegacyWritesAdmitted } = require('../../lib/parle/legacyWriteBarrier')
  await assert.rejects(assertLegacyWritesAdmitted())
  assert.equal((await listChatMessages(user)).length, 0)
})

test('wrap operator refuses without freeze and leaves chat_memory unchanged', async (t) => {
  const { spawnSync } = require('child_process')
  const path = require('path')
  const ident = await db.query(`SELECT current_setting('neon.branch_id', true) AS branch_id`)
  assert.equal(ident.rows[0].branch_id, CURRENT_REHEARSAL_BRANCH)
  const user = await createSynth('wrap-refuse')
  t.after(async () => {
    await setLegacyWriteBarrier({ frozen: false, reason: 'wrap-refuse-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [user])
  })
  await insertChatMessage(user, 'user', 'src-row-untouched')
  const before = await db.query(
    `SELECT id, text, created_at FROM chat_memory WHERE user_id = $1 ORDER BY created_at, id`,
    [user],
  )
  const ran = spawnSync(
    process.execPath,
    [path.join('scripts', 'wrap-legacy-timeline.js'), `--user-id=${user}`],
    { cwd: path.join(__dirname, '..', '..'), env: process.env, encoding: 'utf8' },
  )
  assert.notEqual(ran.status, 0)
  assert.match(`${ran.stderr || ''}\n${ran.stdout || ''}`, /not frozen/)
  const primary = spawnSync(
    process.execPath,
    [path.join('scripts', 'wrap-legacy-timeline.js'), `--user-id=${user}`, '--authorize-primary-wrap'],
    { cwd: path.join(__dirname, '..', '..'), env: process.env, encoding: 'utf8' },
  )
  assert.notEqual(primary.status, 0)
  assert.match(`${primary.stderr || ''}\n${primary.stdout || ''}`, /not executable|refusing primary/i)
  const after = await db.query(
    `SELECT id, text, created_at FROM chat_memory WHERE user_id = $1 ORDER BY created_at, id`,
    [user],
  )
  assert.equal(after.rows.length, before.rows.length)
  assert.equal(String(after.rows[0].id), String(before.rows[0].id))
  assert.equal(after.rows[0].text, before.rows[0].text)
})

test('cutover recovery scenarios A–E keep reads and never unfreeze a partial wrap', async () => {
  const ident = await db.query(`SELECT current_setting('neon.branch_id', true) AS branch_id`)
  if (ident.rows[0].branch_id !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error('expected rehearsal')
  }
  const user = await createSynth('recovery')
  const after = []
  after.push(async () => {
    await setLegacyWriteBarrier({ frozen: false, reason: 'recovery-reset' }).catch(() => {})
    await setV2Rollout({ writes: false, ui: false, reason: 'recovery-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = $1', [user])
  })
  try {
    await insertChatMessage(user, 'user', 'recovery-src')
    const beforeFreeze = await listChatMessages(user)
    assert.equal(beforeFreeze.length, 1)

    await setLegacyWriteBarrier({ frozen: true, reason: 'recovery-B' })
    const afterFreeze = await listChatMessages(user)
    assert.equal(afterFreeze.length, 1)
    await assert.rejects(insertChatMessage(user, 'assistant', 'must-not-land'))

    const mid = await wrapUserLegacyTimeline(user, {
      writesQuiesced: false,
      batchSize: 1,
      maxBatches: 1,
    })
    assert.notEqual(mid.state, 'migrated')
    const wrapRows = await db.query(
      `SELECT COUNT(*)::int AS n FROM conversation_messages cm
       JOIN conversations c ON c.id = cm.conversation_id
       WHERE c.user_id = $1 AND c.origin = 'legacy_timeline'`,
      [user],
    )
    assert.ok(wrapRows.rows[0].n >= 1)
    const stillFrozen = await readLegacyWriteStatus()
    assert.equal(stillFrozen.frozen, true)

    const done = await wrapUserLegacyTimeline(user, { writesQuiesced: true })
    assert.equal(done.complete, true)
    assert.equal((await listChatMessages(user)).length, 1)

    await setV2Rollout({ writes: true, ui: true, reason: 'recovery-E' })
    process.env.PARLE_V2_WRITES = '1'
    const { createConversation } = require('../../lib/parle/conversations')
    const live = await createConversation(user, { origin: 'live' })
    assert.ok(live.id)
    const barrier = await readLegacyWriteStatus()
    assert.equal(barrier.frozen, true)
    await assert.rejects(insertChatMessage(user, 'user', 'post-v2-legacy'))

    const wrapRow = await db.query(
      `SELECT id FROM conversations WHERE user_id = $1 AND origin = 'legacy_timeline'`,
      [user],
    )
    const seq = await db.query(
      `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM conversation_messages WHERE conversation_id = $1`,
      [wrapRow.rows[0].id],
    )
    const { PREFIX } = require('../../lib/security/encryption')
    const { EXTRA_DESTINATION_ROWS } = require('../../lib/parle/legacyWrapCopy')
    await db.query(
      `INSERT INTO conversation_messages
        (conversation_id, user_id, role, seq, text_enc, created_at)
       VALUES ($1, $2, 'user', $3, $4, now())`,
      [wrapRow.rows[0].id, user, seq.rows[0].seq, `${PREFIX}recovery-extra`],
    )
    await assert.rejects(
      wrapUserLegacyTimeline(user, { writesQuiesced: true }),
      (error) => String(error.message || error) === EXTRA_DESTINATION_ROWS,
    )
    const extraState = await db.query(`SELECT state FROM user_chat_migration WHERE user_id = $1`, [user])
    assert.notEqual(extraState.rows[0].state, 'migrated')
    assert.equal((await readLegacyWriteStatus()).frozen, true)
    assert.ok(live.id)
    await setV2Rollout({ writes: false, ui: false, reason: 'recovery-writes-off' })
    process.env.PARLE_V2_WRITES = ''
    assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)
    await setV2Rollout({ writes: true, ui: false, reason: 'recovery-ui-off' })
    process.env.PARLE_V2_WRITES = '1'
    const afterUiOff = await readV2Rollout({ env: { ...process.env, PARLE_V2_WRITES: '1' } })
    assert.equal(afterUiOff.writes, true)
    assert.equal(afterUiOff.ui, false)
    assert.equal((await listChatMessages(user)).length, 1)
  } finally {
    process.env.PARLE_V2_WRITES = ''
    for (const fn of after) await fn()
  }
})

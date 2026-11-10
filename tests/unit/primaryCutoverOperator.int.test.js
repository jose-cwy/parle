const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

process.env.REHEARSAL_DATABASE_URL = ''
loadEnvLocal()

const RUN = process.env.PARLE_SYNTHETIC_LOCAL === '1'
const {
  EXPECTED_PROJECT_ID,
  SYNTHETIC_LOCAL_BRANCH_ID,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
} = require('../../scripts/rehearsalEnv')
const {
  OPS,
  SYNTHETIC_DATABASE,
  runCutoverOperator,
  ownerHash,
} = require('../../lib/parle/primaryCutoverOps')

const STAMP = Date.now()

function flags(op, extras = []) {
  const spec = OPS[op]
  const extra = op === 'freeze' ? [spec.confirmFlag] : []
  return [
    `--op=${op}`,
    spec.authorizeFlag,
    spec.executeFlag,
    ...extra,
    `--require-project=${EXPECTED_PROJECT_ID}`,
    `--require-branch=${SYNTHETIC_LOCAL_BRANCH_ID}`,
    `--require-database=${SYNTHETIC_DATABASE}`,
    ...extras,
  ]
}

function writeAttest(overrides = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-synth-attest-'))
  const file = path.join(dir, 'attest.json')
  const createdAt = new Date().toISOString()
  const attest = {
    projectId: EXPECTED_PROJECT_ID,
    parentBranchId: SYNTHETIC_LOCAL_BRANCH_ID,
    backupBranchId: 'br-synthetic-backup-ok',
    database: SYNTHETIC_DATABASE,
    createdAt,
    lsn: '0/SYNTHLSN',
    ledger: [
      '0003_phase3_analytics.sql',
      '0004_auth_identities.sql',
      '0005_conversations_v2.sql',
      '0006_conversation_lease_token.sql',
      '0007_legacy_wrap_migration.sql',
      '0008_legacy_wrap_origin_triggers.sql',
      '0009_timeline_revision.sql',
      '0010_parle_ops_controls.sql',
      '0011_legacy_write_barrier.sql',
      '0012_chat_memory_write_guard.sql',
      '0013_parle_v2_rollout.sql',
    ],
    frozen: false,
    writes: false,
    ui: false,
    ...overrides,
  }
  fs.writeFileSync(file, JSON.stringify(attest))
  return { file, dir, createdAt, attest }
}

async function createUser(db, label) {
  const email = `synth-op-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('synth-pass', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, password, label],
  )
  return inserted.rows[0].id
}

function deps(db) {
  const { setLegacyWriteBarrier } = require('../../lib/parle/legacyWriteBarrier')
  const { wrapUserLegacyTimeline, listEligibleOwners } = require('../../lib/parle/legacyWrapCopy')
  const { setV2Rollout, legacyHistoryReadyForUi } = require('../../lib/parle/v2Rollout')
  return {
    query: (text, params) => db.query(text, params),
    wrapUser: (userId, options) => wrapUserLegacyTimeline(userId, options),
    listOwners: () => listEligibleOwners(),
    setBarrier: (options) => setLegacyWriteBarrier(options),
    setRollout: (options) => setV2Rollout(options),
    historyReady: () => legacyHistoryReadyForUi((text, params) => db.query(text, params)),
    generationAvailable: true,
    env: process.env,
  }
}

test('synthetic operator runbook: refusals, freeze/wrap/activate, recovery without unfreeze', {
  skip: !RUN,
}, async (t) => {
  assert.equal(PRIMARY_CUTOVER_EXECUTE_ENABLED, false)
  const db = require('../../lib/db')
  const { insertChatMessage, listChatMessages } = require('../../lib/chatMemoryDb')
  const { setLegacyWriteBarrier, readLegacyWriteStatus } = require('../../lib/parle/legacyWriteBarrier')
  const { setV2Rollout, v2WritesAllowed, v2UiAllowed, legacyHistoryReadyForUi } = require('../../lib/parle/v2Rollout')
  const { wrapUserLegacyTimeline, EXTRA_DESTINATION_ROWS } = require('../../lib/parle/legacyWrapCopy')
  const { createConversation, getConversation } = require('../../lib/parle/conversations')
  const { PREFIX } = require('../../lib/security/encryption')
  const opDeps = deps(db)
  const attest = writeAttest()
  const freezeArgs = flags('freeze', [
    `--backup-attest=${attest.file}`,
    '--require-backup-branch=br-synthetic-backup-ok',
    `--backup-parent=${SYNTHETIC_LOCAL_BRANCH_ID}`,
    `--backup-min-created-at=${attest.createdAt}`,
    '--backup-max-age-minutes=120',
  ])

  await setV2Rollout({ writes: false, ui: false, reason: 'synth-op-start' }).catch(() => {})
  const startBarrier = await readLegacyWriteStatus()
  if (startBarrier.frozen) {
    await setLegacyWriteBarrier({ frozen: false, reason: 'synth-op-start' })
  }

  const a = await createUser(db, 'a')
  const b = await createUser(db, 'b')
  const broken = await createUser(db, 'broken')
  t.after(async () => {
    process.env.PARLE_V2_WRITES = ''
    await setV2Rollout({ writes: false, ui: false, reason: 'synth-op-reset' }).catch(() => {})
    await setLegacyWriteBarrier({ frozen: false, reason: 'synth-op-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [[a, b, broken]])
    fs.rmSync(attest.dir, { recursive: true, force: true })
  })

  await insertChatMessage(a, 'user', 'op-a-user')
  await insertChatMessage(a, 'assistant', 'op-a-assistant')
  await insertChatMessage(b, 'user', 'op-b-user')
  await insertChatMessage(broken, 'user', 'op-broken-user')

  await assert.rejects(
    runCutoverOperator({ op: 'wrap', argv: flags('wrap', [`--user-id=${a}`]), ...opDeps }),
    /frozen/,
  )

  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: flags('freeze', [
        `--backup-attest=${attest.file}`,
        '--require-backup-branch=br-wrong-backup',
        `--backup-parent=${SYNTHETIC_LOCAL_BRANCH_ID}`,
        `--backup-min-created-at=${attest.createdAt}`,
      ]),
      ...opDeps,
    }),
    /backup branch name/,
  )

  const stale = writeAttest({ createdAt: '2020-01-01T00:00:00.000Z' })
  t.after(() => fs.rmSync(stale.dir, { recursive: true, force: true }))
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: flags('freeze', [
        `--backup-attest=${stale.file}`,
        '--require-backup-branch=br-synthetic-backup-ok',
        `--backup-parent=${SYNTHETIC_LOCAL_BRANCH_ID}`,
        '--backup-max-age-minutes=30',
      ]),
      ...opDeps,
    }),
    /stale/,
  )

  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: flags('freeze').filter((item) => item !== OPS.freeze.executeFlag).concat([
        `--backup-attest=${attest.file}`,
        '--require-backup-branch=br-synthetic-backup-ok',
        `--backup-parent=${SYNTHETIC_LOCAL_BRANCH_ID}`,
        `--backup-min-created-at=${attest.createdAt}`,
      ]),
      ...opDeps,
    }),
    /execute-primary-freeze/,
  )

  const started = Date.now()
  const frozen = await runCutoverOperator({ op: 'freeze', argv: freezeArgs, ...opDeps })
  assert.equal(frozen.ok, true)
  assert.equal(frozen.barrier.frozen, true)
  const epoch = Number(frozen.barrier.epoch)
  assert.equal((await readLegacyWriteStatus()).frozen, true)
  await assert.rejects(insertChatMessage(a, 'user', 'must-not-admit'))
  assert.equal((await listChatMessages(a)).length, 2)

  await assert.rejects(
    runCutoverOperator({ op: 'freeze', argv: freezeArgs, ...opDeps }),
    /already frozen/,
  )
  const epochAfter = await db.query(`SELECT epoch FROM parle_legacy_write_barrier WHERE key = 'chat_memory'`)
  assert.equal(Number(epochAfter.rows[0].epoch), epoch)

  const failedWrap = await wrapUserLegacyTimeline(broken, {
    writesQuiesced: true,
    failBeforeCommit: true,
  }).catch((error) => error)
  assert.equal(String(failedWrap.message || failedWrap), 'injected_txn_failure')
  assert.equal((await listChatMessages(broken))[0].text, 'op-broken-user')
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  await assert.rejects(
    runCutoverOperator({ op: 'writesOn', argv: flags('writesOn'), ...opDeps }),
    /reconciliation/,
  )

  const wrapA = await runCutoverOperator({
    op: 'wrap',
    argv: flags('wrap', [`--user-id=${a}`]),
    ...opDeps,
  })
  assert.equal(wrapA.results[0].complete, true)
  assert.equal(wrapA.results[0].owner, ownerHash(a))

  const wrapAAgain = await runCutoverOperator({
    op: 'wrap',
    argv: flags('wrap', [`--user-id=${a}`]),
    ...opDeps,
  })
  assert.equal(wrapAAgain.results[0].complete, true)

  const all = await runCutoverOperator({ op: 'reconcile', argv: flags('reconcile'), ...opDeps })
  assert.equal(all.historyReady, true)
  const wrapMs = Date.now() - started

  await assert.rejects(
    runCutoverOperator({
      op: 'uiOn',
      argv: flags('uiOn'),
      ...opDeps,
    }),
    /writes/,
  )

  const writes = await runCutoverOperator({ op: 'writesOn', argv: flags('writesOn'), ...opDeps })
  assert.equal(writes.ok, true)
  process.env.PARLE_V2_WRITES = '1'
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
  const live = await createConversation(a, { origin: 'live' })
  assert.ok(live.id)

  const writesAgain = await runCutoverOperator({ op: 'writesOn', argv: flags('writesOn'), ...opDeps })
  assert.equal(writesAgain.already, true)

  const ui = await runCutoverOperator({ op: 'uiOn', argv: flags('uiOn'), ...opDeps })
  assert.equal(ui.ok, true)
  assert.equal(await v2UiAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)

  const disable = await runCutoverOperator({
    op: 'emergencyDisable',
    argv: flags('emergencyDisable'),
    ...opDeps,
  })
  assert.equal(disable.unfrozen, false)
  process.env.PARLE_V2_WRITES = ''
  assert.equal(await v2UiAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)
  const kept = await getConversation(a, live.id)
  assert.ok((kept.conversation || kept).id)
  assert.equal((await listChatMessages(a)).length, 2)
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  const wrapRow = await db.query(
    `SELECT id FROM conversations WHERE user_id = $1 AND origin = 'legacy_timeline'`,
    [a],
  )
  const seq = await db.query(
    `SELECT COALESCE(MAX(seq), 0) + 1 AS seq FROM conversation_messages WHERE conversation_id = $1`,
    [wrapRow.rows[0].id],
  )
  await db.query(
    `INSERT INTO conversation_messages
      (conversation_id, user_id, role, seq, text_enc, created_at)
     VALUES ($1, $2, 'user', $3, $4, now())`,
    [wrapRow.rows[0].id, a, seq.rows[0].seq, `${PREFIX}extra`],
  )
  await assert.rejects(
    wrapUserLegacyTimeline(a, { writesQuiesced: true }),
    (error) => String(error.message || error) === EXTRA_DESTINATION_ROWS,
  )
  assert.equal(await legacyHistoryReadyForUi((text, params) => db.query(text, params)), false)
  assert.equal((await readLegacyWriteStatus()).frozen, true)

  console.log(JSON.stringify({
    synthOperatorThroughputMs: wrapMs,
    note: 'includes freeze, failed wrap, owner wrap, reconcile, writes, ui, disable',
  }))
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const {
  OPS,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  PRIMARY_DATABASE,
  SYNTHETIC_DATABASE,
  assertPreparedNotExecutable,
  wrapPreconditions,
  writesOnPreconditions,
  uiOnPreconditions,
  recoveryNotes,
  classifyTarget,
  admissionOrThrow,
  executionAllowed,
  verifyBackupAttest,
} = require('../../lib/parle/primaryCutoverOps')
const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  SYNTHETIC_LOCAL_BRANCH_ID,
} = require('../../scripts/rehearsalEnv')

const primary = { project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }
const rehearsal = { project_id: EXPECTED_PROJECT_ID, branch_id: 'br-rough-lab-apixtzmm' }
const synthetic = { project_id: EXPECTED_PROJECT_ID, branch_id: SYNTHETIC_LOCAL_BRANCH_ID }

function flags(op) {
  const spec = OPS[op]
  const extra = op === 'freeze' ? [spec.confirmFlag] : []
  if (op === 'wrap') extra.push('--user-id=00000000-0000-0000-0000-000000000001')
  return [spec.authorizeFlag, spec.executeFlag, ...extra]
}

function identityFlags(branch, database) {
  return [
    `--require-project=${EXPECTED_PROJECT_ID}`,
    `--require-branch=${branch}`,
    `--require-database=${database}`,
  ]
}

test('primary execute remains disabled even with matching authorization flags', () => {
  assert.equal(PRIMARY_CUTOVER_EXECUTE_ENABLED, false)
  for (const op of Object.keys(OPS)) {
    assert.throws(
      () => assertPreparedNotExecutable(op, flags(op), primary),
      /prepared but not executable in this phase/,
    )
  }
  assert.equal(executionAllowed('primary', {}), false)
})

test('primary operators refuse alternate URLs, retries, wrong host, and missing flags', () => {
  assert.throws(
    () => assertPreparedNotExecutable('freeze', [...flags('freeze'), '--database-url=postgres://x'], primary),
    /database-url/,
  )
  assert.throws(
    () => assertPreparedNotExecutable('wrap', [...flags('wrap'), '--allow-destructive'], primary),
    /destructive/,
  )
  assert.throws(
    () => assertPreparedNotExecutable('writesOn', flags('writesOn'), rehearsal),
    /rehearsal/,
  )
  assert.throws(
    () => assertPreparedNotExecutable('freeze', [OPS.freeze.authorizeFlag, OPS.freeze.executeFlag], primary),
    /confirm-legacy-send-downtime/,
  )
  assert.throws(
    () => assertPreparedNotExecutable('uiOn', [OPS.uiOn.authorizeFlag], primary),
    /missing --execute-primary-v2-ui-on/,
  )
})

test('admission refuses wrong project, branch, and database flags', () => {
  assert.throws(
    () => admissionOrThrow({
      op: 'freeze',
      argv: [...flags('freeze'), ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE)],
      identity: { project_id: 'other', branch_id: PRIMARY_BRANCH_ID },
      database: PRIMARY_DATABASE,
      env: {},
    }),
    /unexpected Neon project/,
  )
  assert.throws(
    () => admissionOrThrow({
      op: 'freeze',
      argv: [...flags('freeze'), ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE)],
      identity: primary,
      database: 'wrongdb',
      env: {},
    }),
    /require-database/,
  )
  assert.throws(
    () => admissionOrThrow({
      op: 'reconcile',
      argv: [...flags('reconcile'), ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE)],
      identity: rehearsal,
      database: PRIMARY_DATABASE,
      env: {},
    }),
    /rehearsal/,
  )
})

test('synthetic loopback target is classified separately from primary', () => {
  assert.equal(classifyTarget(primary, {}), 'primary')
  assert.equal(
    classifyTarget(
      synthetic,
      { PARLE_SYNTHETIC_LOCAL: '1', DATABASE_URL: 'postgresql://parle@127.0.0.1:20001/parle_synth' },
    ),
    'synthetic',
  )
  assert.equal(
    classifyTarget(synthetic, { PARLE_SYNTHETIC_LOCAL: '1', DATABASE_URL: 'postgres://neon.tech/neondb' }),
    'unknown',
  )
})

test('backup attest refuses missing, mismatched, and stale snapshots', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-attest-'))
  const file = path.join(dir, 'attest.json')
  const createdAt = new Date().toISOString()
  const attest = {
    projectId: EXPECTED_PROJECT_ID,
    parentBranchId: PRIMARY_BRANCH_ID,
    backupBranchId: 'br-muddy-base-apwgztl8',
    database: PRIMARY_DATABASE,
    createdAt,
    lsn: '0/ABCDEF',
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
  }
  fs.writeFileSync(file, JSON.stringify(attest))
  const argv = [
    `--backup-attest=${file}`,
    `--require-backup-branch=${attest.backupBranchId}`,
    `--backup-parent=${PRIMARY_BRANCH_ID}`,
    `--backup-min-created-at=${createdAt}`,
    '--backup-max-age-minutes=120',
  ]
  const ok = verifyBackupAttest({
    attest,
    argv,
    identity: primary,
    database: PRIMARY_DATABASE,
    now: new Date(createdAt),
  })
  assert.equal(ok.lsn, '0/ABCDEF')
  assert.throws(
    () => verifyBackupAttest({
      attest: null,
      argv,
      identity: primary,
      database: PRIMARY_DATABASE,
    }),
    /backup-attest/,
  )
  assert.throws(
    () => verifyBackupAttest({
      attest: { ...attest, backupBranchId: 'br-other' },
      argv,
      identity: primary,
      database: PRIMARY_DATABASE,
      now: new Date(createdAt),
    }),
    /backup branch name/,
  )
  assert.throws(
    () => verifyBackupAttest({
      attest: { ...attest, createdAt: '2020-01-01T00:00:00.000Z' },
      argv: [...argv, '--backup-max-age-minutes=1'],
      identity: primary,
      database: PRIMARY_DATABASE,
      now: new Date(createdAt),
    }),
    /stale|older/,
  )
  fs.rmSync(dir, { recursive: true, force: true })
})

test('wrap and UI activation preconditions stay fail-closed', () => {
  assert.throws(() => wrapPreconditions({ source: 'db', frozen: false }), /frozen/)
  wrapPreconditions({ source: 'db', frozen: true })
  assert.throws(() => writesOnPreconditions({ historyReady: false, frozen: true }), /reconciliation/)
  assert.throws(() => writesOnPreconditions({ historyReady: true, frozen: false }), /frozen/)
  writesOnPreconditions({ historyReady: true, frozen: true, generationAvailable: true })
  assert.throws(() => uiOnPreconditions({ historyReady: true, writes: false }), /writes/)
  assert.throws(() => uiOnPreconditions({ historyReady: false, writes: true }), /reconciliation/)
  uiOnPreconditions({ historyReady: true, writes: true })
  const notes = recoveryNotes()
  assert.match(notes.freezeDowntime, /503/)
  assert.match(notes.generationSeparate, /read_only/)
  assert.match(notes.noDestructiveRestore, /0011/)
  assert.match(notes.sendingDecisionTree, /never unfreeze/)
})

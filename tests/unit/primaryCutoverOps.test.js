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
  enabledPrimaryExecuteOp,
  runCutoverOperator,
  verifyBackupAttest,
  EXPECTED_LEDGER,
} = require('../../lib/parle/primaryCutoverOps')
const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  SYNTHETIC_LOCAL_BRANCH_ID,
  CURRENT_REHEARSAL_BRANCH,
} = require('../../scripts/rehearsalEnv')

const primary = { project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }
const rehearsal = { project_id: EXPECTED_PROJECT_ID, branch_id: CURRENT_REHEARSAL_BRANCH }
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

test('application pages cannot invoke cutover operators or env-enable them', () => {
  const chat = fs.readFileSync(path.join(__dirname, '../../pages/chat.js'), 'utf8')
  const status = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/v2-status.js'), 'utf8')
  const send = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/send.js'), 'utf8')
  for (const source of [chat, status, send]) {
    assert.equal(source.includes('runCutoverOperator'), false)
    assert.equal(source.includes('enable-primary-execute'), false)
    assert.equal(source.includes('PRIMARY_CUTOVER_EXECUTE_ENABLED'), false)
  }
})

test('primary execute remains disabled even with matching authorization flags', () => {
  assert.equal(PRIMARY_CUTOVER_EXECUTE_ENABLED, false)
  for (const op of Object.keys(OPS)) {
    assert.throws(
      () => assertPreparedNotExecutable(op, flags(op), primary),
      /prepared but not executable in this phase/,
    )
  }
  assert.equal(executionAllowed('primary', {}), false)
  assert.equal(executionAllowed('primary', { PRIMARY_CUTOVER_EXECUTE_ENABLED: 'true' }), false)
  assert.equal(executionAllowed('primary', { PRIMARY_CUTOVER_EXECUTE_ENABLED: '1' }, flags('freeze'), 'freeze'), false)
})

test('primary execute requires a matching one-op CLI enablement and ignores env', () => {
  assert.equal(
    executionAllowed('primary', {}, ['--enable-primary-execute=freeze'], 'freeze'),
    true,
  )
  assert.equal(
    executionAllowed('primary', { PRIMARY_CUTOVER_EXECUTE_ENABLED: 'true' }, ['--enable-primary-execute=wrap'], 'freeze'),
    false,
  )
  assert.equal(enabledPrimaryExecuteOp(['--enable-primary-execute=freeze']), 'freeze')
  assert.throws(
    () => enabledPrimaryExecuteOp(['--enable-primary-execute=freeze', '--enable-primary-execute=wrap']),
    /exactly one operation/,
  )
  assert.throws(
    () => enabledPrimaryExecuteOp(['--enable-primary-execute=all']),
    /known operator/,
  )
  assert.equal(
    executionAllowed(
      'synthetic',
      { PARLE_SYNTHETIC_LOCAL: '1', DATABASE_URL: 'postgresql://parle@127.0.0.1:20001/parle_synth' },
      [],
      'freeze',
    ),
    true,
  )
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

function primaryQuery(state = {}) {
  const frozen = state.frozen === true
  const epoch = state.epoch == null ? 0 : state.epoch
  const writes = state.writes === true
  const ui = state.ui === true
  const projectId = state.project_id || EXPECTED_PROJECT_ID
  const branchId = state.branch_id || PRIMARY_BRANCH_ID
  const database = state.database || PRIMARY_DATABASE
  const ledger = (state.ledger || EXPECTED_LEDGER).map((version) => ({ version }))
  return async (text) => {
    if (text.includes('neon.project_id')) {
      return { rows: [{ project_id: projectId, branch_id: branchId, database }] }
    }
    if (text.includes('schema_migrations')) return { rows: ledger }
    if (text.includes('parle_legacy_write_barrier')) {
      return { rows: [{ frozen, epoch, reason: 'default_live', updated_at: new Date() }] }
    }
    if (text.includes('pg_trigger')) return { rows: [{ tgenabled: 'O' }] }
    if (text.includes('parle_v2_rollout')) {
      return {
        rows: [
          { key: 'ui', enabled: ui, epoch: '0' },
          { key: 'writes', enabled: writes, epoch: '0' },
        ],
      }
    }
    return {
      rows: [{
        chat_memory: '176',
        owners: '8',
        conversations: '0',
        conversation_messages: '0',
        migrated: '0',
        wrap_in_progress: '0',
      }],
    }
  }
}

function freezeAttestArgv(createdAt = new Date().toISOString()) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-primary-gate-'))
  const file = path.join(dir, 'attest.json')
  const attest = {
    projectId: EXPECTED_PROJECT_ID,
    parentBranchId: PRIMARY_BRANCH_ID,
    backupBranchId: 'br-long-pine-ap1aid5c',
    database: PRIMARY_DATABASE,
    createdAt,
    lsn: '0/52E2728',
    ledger: EXPECTED_LEDGER.slice(),
    frozen: false,
    writes: false,
    ui: false,
  }
  fs.writeFileSync(file, JSON.stringify(attest))
  return {
    dir,
    argv: [
      ...flags('freeze'),
      ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE),
      `--backup-attest=${file}`,
      '--require-backup-branch=br-long-pine-ap1aid5c',
      `--backup-parent=${PRIMARY_BRANCH_ID}`,
      `--backup-min-created-at=${createdAt}`,
      '--backup-max-age-minutes=120',
    ],
  }
}

test('mocked primary freeze honors one-op enablement and all refusal gates', async () => {
  const createdAt = new Date().toISOString()
  const pack = freezeAttestArgv(createdAt)
  const calls = { barrier: 0 }
  const deps = {
    query: primaryQuery(),
    now: new Date(createdAt),
    wrapUser: async () => { throw new Error('wrap must not run') },
    listOwners: async () => [],
    setBarrier: async () => {
      calls.barrier += 1
      return { frozen: true, epoch: 1, reason: 'primary_cutover_freeze' }
    },
    setRollout: async () => { throw new Error('rollout must not run') },
    historyReady: async () => false,
    generationAvailable: true,
    env: { PRIMARY_CUTOVER_EXECUTE_ENABLED: 'true' },
  }
  await assert.rejects(
    runCutoverOperator({ op: 'freeze', argv: pack.argv, ...deps }),
    /not executable/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: pack.argv.filter((item) => item !== OPS.freeze.authorizeFlag).concat(['--enable-primary-execute=freeze']),
      ...deps,
    }),
    /authorize-primary-freeze/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: [...pack.argv, '--enable-primary-execute=wrap'],
      ...deps,
    }),
    /not executable/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: [...pack.argv, '--enable-primary-execute=freeze', '--enable-primary-execute=wrap'],
      ...deps,
    }),
    /exactly one operation/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: pack.argv.concat(['--enable-primary-execute=freeze']).map((item) => (
        item.startsWith('--require-project=') ? '--require-project=other-project' : item
      )),
      ...deps,
    }),
    /require-project/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: pack.argv.concat(['--enable-primary-execute=freeze']),
      ...deps,
      query: primaryQuery({ project_id: 'other-project' }),
    }),
    /unexpected Neon project/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: pack.argv.concat(['--enable-primary-execute=freeze']),
      ...deps,
      now: new Date(Date.parse(createdAt) + 121 * 60 * 1000),
    }),
    /stale/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'freeze',
      argv: pack.argv.concat(['--enable-primary-execute=freeze']),
      ...deps,
      query: primaryQuery({ frozen: true, epoch: 1 }),
    }),
    /already frozen/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'wrap',
      argv: [...flags('wrap'), ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE), '--enable-primary-execute=wrap'],
      ...deps,
    }),
    /frozen/,
  )
  await assert.rejects(
    runCutoverOperator({
      op: 'writesOn',
      argv: [...flags('writesOn'), ...identityFlags(PRIMARY_BRANCH_ID, PRIMARY_DATABASE), '--enable-primary-execute=writesOn'],
      ...deps,
      query: primaryQuery({ frozen: true, epoch: 1 }),
    }),
    /reconciliation/,
  )
  const ok = await runCutoverOperator({
    op: 'freeze',
    argv: pack.argv.concat(['--enable-primary-execute=freeze']),
    ...deps,
  })
  assert.equal(ok.ok, true)
  assert.equal(ok.target, 'primary')
  assert.equal(calls.barrier, 1)
  fs.rmSync(pack.dir, { recursive: true, force: true })
})

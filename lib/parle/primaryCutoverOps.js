/**
 * Fail-closed cutover operators. PRIMARY_CUTOVER_EXECUTE_ENABLED stays false.
 * Primary mutations require --enable-primary-execute=<op> on the CLI operator
 * for that one op, plus authorize/execute flags. Env vars never authorize.
 * Synthetic-local execution is allowed only on the throwaway loopback cluster.
 */
const fs = require('fs')
const crypto = require('crypto')
const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  CURRENT_REHEARSAL_BRANCH,
  SYNTHETIC_LOCAL_BRANCH_ID,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  syntheticLocalEnabled,
  isLoopbackDatabaseUrl,
} = require('../../scripts/rehearsalEnv')
const { BARRIER_RECOVERY_INVARIANT } = require('./legacyWriteBarrier')

const EXPECTED_LEDGER = Object.freeze([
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
])
const PRIMARY_DATABASE = 'neondb'
const SYNTHETIC_DATABASE = 'parle_synth'
const DEFAULT_BACKUP_MAX_AGE_MINUTES = 120

const OPS = Object.freeze({
  freeze: {
    id: 'freeze',
    authorizeFlag: '--authorize-primary-freeze',
    executeFlag: '--execute-primary-freeze',
    confirmFlag: '--confirm-legacy-send-downtime',
  },
  wrap: {
    id: 'wrap',
    authorizeFlag: '--authorize-primary-wrap',
    executeFlag: '--execute-primary-wrap',
  },
  reconcile: {
    id: 'reconcile',
    authorizeFlag: '--authorize-primary-reconcile',
    executeFlag: '--execute-primary-reconcile',
  },
  writesOn: {
    id: 'writesOn',
    authorizeFlag: '--authorize-primary-v2-writes',
    executeFlag: '--execute-primary-v2-writes-on',
  },
  uiOn: {
    id: 'uiOn',
    authorizeFlag: '--authorize-primary-v2-ui',
    executeFlag: '--execute-primary-v2-ui-on',
  },
  emergencyDisable: {
    id: 'emergencyDisable',
    authorizeFlag: '--authorize-primary-v2-emergency-disable',
    executeFlag: '--execute-primary-v2-emergency-disable',
  },
})

function flagPresent(argv, flag) {
  return (argv || []).includes(flag)
}

function argValue(argv, prefix) {
  const raw = (argv || []).find((item) => String(item).startsWith(prefix))
  return raw ? raw.slice(prefix.length) : null
}

const ENABLE_PRIMARY_EXECUTE_PREFIX = '--enable-primary-execute='

function enabledPrimaryExecuteOp(argv = []) {
  const flags = (argv || []).filter((item) => String(item).startsWith(ENABLE_PRIMARY_EXECUTE_PREFIX))
  if (flags.length === 0) return null
  if (flags.length > 1) {
    throw fail('not_executable', 'enable-primary-execute must name exactly one operation')
  }
  const op = flags[0].slice(ENABLE_PRIMARY_EXECUTE_PREFIX.length)
  if (!op || !OPS[op]) {
    throw fail('not_executable', 'enable-primary-execute must match a known operator')
  }
  return op
}

function ownerHash(userId) {
  return crypto.createHash('sha256').update(String(userId || '')).digest('hex').slice(0, 12)
}

function fail(code, message) {
  const error = new Error(message)
  error.code = code
  return error
}

function assertNoUnsafeCli(argv = []) {
  if (argv.some((item) => String(item).startsWith('--database-url='))) {
    throw fail('unsafe_cli', 'refusing --database-url; operators use the process DATABASE_URL only')
  }
  if (flagPresent(argv, '--retry-failed') || flagPresent(argv, '--allow-destructive')) {
    throw fail('unsafe_cli', 'refusing retry or destructive flags on primary cutover operators')
  }
}

function classifyTarget(identity = {}, env = process.env) {
  if (identity.project_id !== EXPECTED_PROJECT_ID) return 'unknown'
  if (identity.branch_id === CURRENT_REHEARSAL_BRANCH) return 'rehearsal'
  if (
    identity.branch_id === SYNTHETIC_LOCAL_BRANCH_ID
    && syntheticLocalEnabled(env)
    && isLoopbackDatabaseUrl(env.DATABASE_URL)
  ) {
    return 'synthetic'
  }
  if (identity.branch_id === PRIMARY_BRANCH_ID) {
    return 'primary'
  }
  return 'unknown'
}

function expectedDatabase(target) {
  if (target === 'primary') return PRIMARY_DATABASE
  if (target === 'synthetic') return SYNTHETIC_DATABASE
  return null
}

function expectedBranch(target) {
  if (target === 'primary') return PRIMARY_BRANCH_ID
  if (target === 'synthetic') return SYNTHETIC_LOCAL_BRANCH_ID
  return null
}

function parseBackupAttest(argv = []) {
  const path = argValue(argv, '--backup-attest=')
  if (!path) return null
  const raw = fs.readFileSync(path, 'utf8')
  return JSON.parse(raw)
}

function ledgerApplied(versions = []) {
  const applied = new Set((versions || []).map((item) => String(item)))
  return EXPECTED_LEDGER.every((name) => applied.has(name) || applied.has(name.replace(/\.sql$/, '')))
}

function verifyBackupAttest({ attest, argv = [], identity = {}, database, now = new Date() }) {
  if (!attest) {
    throw fail('missing_backup', 'freeze requires --backup-attest=<json>')
  }
  const requiredBranch = argValue(argv, '--require-backup-branch=')
  const parent = argValue(argv, '--backup-parent=')
  const minCreated = argValue(argv, '--backup-min-created-at=')
  const maxAge = Number(argValue(argv, '--backup-max-age-minutes=') || DEFAULT_BACKUP_MAX_AGE_MINUTES)
  if (!requiredBranch) throw fail('missing_backup', 'missing --require-backup-branch')
  if (!parent) throw fail('missing_backup', 'missing --backup-parent')
  if (attest.projectId !== EXPECTED_PROJECT_ID || attest.projectId !== identity.project_id) {
    throw fail('stale_backup', 'backup attest project mismatch')
  }
  if (attest.backupBranchId !== requiredBranch) {
    throw fail('stale_backup', 'backup branch name mismatch')
  }
  if (attest.parentBranchId !== parent || attest.parentBranchId !== identity.branch_id) {
    throw fail('stale_backup', 'backup parent is not the live branch')
  }
  if (attest.database !== database) {
    throw fail('stale_backup', 'backup database mismatch')
  }
  if (attest.backupBranchId === identity.branch_id) {
    throw fail('stale_backup', 'backup branch must not be the live primary')
  }
  if (attest.frozen !== false || attest.writes !== false || attest.ui !== false) {
    throw fail('stale_backup', 'backup was not captured while unfrozen with V2 off')
  }
  if (!ledgerApplied(attest.ledger || [])) {
    throw fail('stale_backup', 'backup ledger is not 0003-0013')
  }
  const createdAt = new Date(attest.createdAt)
  if (Number.isNaN(createdAt.getTime())) {
    throw fail('stale_backup', 'backup createdAt is invalid')
  }
  if (minCreated && createdAt.getTime() < new Date(minCreated).getTime()) {
    throw fail('stale_backup', 'backup is older than --backup-min-created-at')
  }
  const ageMs = now.getTime() - createdAt.getTime()
  if (ageMs > maxAge * 60 * 1000) {
    throw fail('stale_backup', 'backup is stale for the freeze window')
  }
  if (ageMs < 0) {
    throw fail('stale_backup', 'backup createdAt is in the future')
  }
  if (!attest.lsn) {
    throw fail('stale_backup', 'backup LSN missing')
  }
  return {
    backupBranchId: attest.backupBranchId,
    parentBranchId: attest.parentBranchId,
    createdAt: attest.createdAt,
    lsn: attest.lsn,
  }
}

function assertRequiredIdentityFlags(argv, identity, database, target) {
  const requireProject = argValue(argv, '--require-project=')
  const requireBranch = argValue(argv, '--require-branch=')
  const requireDatabase = argValue(argv, '--require-database=')
  if (requireProject !== EXPECTED_PROJECT_ID || requireProject !== identity.project_id) {
    throw fail('wrong_project', 'require-project does not match live Neon project')
  }
  if (requireBranch !== identity.branch_id || requireBranch !== expectedBranch(target)) {
    throw fail('wrong_branch', 'require-branch does not match live operator target')
  }
  if (requireDatabase !== database || requireDatabase !== expectedDatabase(target)) {
    throw fail('wrong_database', 'require-database does not match live database')
  }
}

function assertOperatorFlags(op, argv) {
  const spec = OPS[op]
  if (!spec) throw fail('unknown_op', `unknown operator ${op}`)
  if (!flagPresent(argv, spec.authorizeFlag)) {
    throw fail('missing_authorization', `missing ${spec.authorizeFlag}`)
  }
  if (!flagPresent(argv, spec.executeFlag)) {
    throw fail('missing_execute', `missing ${spec.executeFlag}`)
  }
  if (op === 'freeze' && !flagPresent(argv, spec.confirmFlag)) {
    throw fail('missing_authorization', 'missing --confirm-legacy-send-downtime')
  }
  if (op === 'wrap' && !argValue(argv, '--user-id=')) {
    throw fail('missing_authorization', 'wrap requires --user-id=<uuid>')
  }
}

function wrapPreconditions(barrier = {}) {
  if (!(barrier.source === 'db' && barrier.frozen === true)) {
    throw fail('unfrozen_wrap', 'genuine wrap requires a frozen legacy write barrier')
  }
}

function writesOnPreconditions({ historyReady, frozen, generationAvailable } = {}) {
  if (frozen !== true) {
    throw fail('writes_precondition', 'V2 writes require the legacy barrier to remain frozen')
  }
  if (historyReady !== true) {
    throw fail('writes_precondition', 'V2 writes require full wrap reconciliation')
  }
  if (generationAvailable === false) {
    throw fail('writes_precondition', 'V2 writes require generation control to allow writes')
  }
}

function uiOnPreconditions({ historyReady, writes } = {}) {
  if (writes !== true) {
    throw fail('ui_precondition', 'V2 UI requires writes to be enabled')
  }
  if (historyReady !== true) {
    throw fail('ui_precondition', 'V2 UI requires full wrap reconciliation')
  }
}

function assertPreparedNotExecutable(op, argv = [], identity = {}, extras = {}) {
  const database = extras.database || PRIMARY_DATABASE
  const env = extras.env || process.env
  assertNoUnsafeCli(argv)
  assertOperatorFlags(op, argv)
  const target = classifyTarget(identity, env)
  if (target === 'unknown' || identity.project_id !== EXPECTED_PROJECT_ID) {
    throw fail('wrong_project', 'unexpected Neon project')
  }
  if (target === 'rehearsal') {
    throw fail('wrong_branch', 'refusing primary operator: rehearsal is not the cutover target')
  }
  if (target === 'primary' && identity.branch_id !== PRIMARY_BRANCH_ID) {
    throw fail('wrong_branch', 'refusing primary operator: not the audited primary branch')
  }
  if (!PRIMARY_CUTOVER_EXECUTE_ENABLED && target === 'primary') {
    throw fail('not_executable', `${OPS[op].id} is prepared but not executable in this phase`)
  }
  throw fail('not_executable', `${OPS[op].id} execute flag is set but primary mutation is still prohibited`)
}

function admissionOrThrow({ op, argv, identity, database, env }) {
  assertNoUnsafeCli(argv)
  const target = classifyTarget(identity, env)
  if (identity.project_id !== EXPECTED_PROJECT_ID) {
    throw fail('wrong_project', 'unexpected Neon project')
  }
  if (target === 'rehearsal') {
    throw fail('wrong_branch', 'refusing primary operator against rehearsal')
  }
  if (target === 'unknown') {
    throw fail('wrong_branch', 'refusing primary operator: not an approved target')
  }
  assertRequiredIdentityFlags(argv, identity, database, target)
  assertOperatorFlags(op, argv)
  return target
}

function executionAllowed(target, env = process.env, argv = [], op = null) {
  const enableFlags = (argv || []).filter((item) => String(item).startsWith(ENABLE_PRIMARY_EXECUTE_PREFIX))
  const enabledOp = enableFlags.length ? enabledPrimaryExecuteOp(argv) : null
  if (target === 'synthetic' && syntheticLocalEnabled(env) && isLoopbackDatabaseUrl(env.DATABASE_URL)) {
    return true
  }
  if (target === 'primary') {
    return Boolean(op) && enabledOp === op
  }
  return false
}

async function readOperatorSnapshot(query) {
  const ident = await query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id,
           current_database() AS database
  `)
  const ledger = await query(
    `SELECT version FROM schema_migrations WHERE status = 'applied' ORDER BY version`,
  )
  const barrier = await query(
    `SELECT frozen, epoch, reason, updated_at
     FROM parle_legacy_write_barrier WHERE key = 'chat_memory'`,
  )
  const trigger = await query(
    `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_chat_memory_legacy_write_barrier'`,
  )
  const rollout = await query(
    `SELECT key, enabled, epoch FROM parle_v2_rollout ORDER BY key`,
  )
  const counts = await query(`
    SELECT
      (SELECT COUNT(*)::bigint FROM chat_memory) AS chat_memory,
      (SELECT COUNT(DISTINCT user_id)::bigint FROM chat_memory) AS owners,
      (SELECT COUNT(*)::bigint FROM conversations) AS conversations,
      (SELECT COUNT(*)::bigint FROM conversation_messages) AS conversation_messages,
      (SELECT COUNT(*)::bigint FROM user_chat_migration WHERE state = 'migrated') AS migrated,
      (SELECT COUNT(*)::bigint FROM user_chat_migration
        WHERE state IN ('migrating', 'interrupted', 'pending_quiesce')) AS wrap_in_progress
  `)
  const writes = rollout.rows.find((row) => row.key === 'writes')
  const ui = rollout.rows.find((row) => row.key === 'ui')
  return {
    identity: {
      project_id: ident.rows[0].project_id,
      branch_id: ident.rows[0].branch_id,
    },
    database: ident.rows[0].database,
    ledger: ledger.rows.map((row) => row.version),
    barrier: barrier.rows[0] || null,
    triggerEnabled: trigger.rows[0]?.tgenabled || null,
    writes: Boolean(writes?.enabled),
    ui: Boolean(ui?.enabled),
    counts: counts.rows[0],
  }
}

async function runCutoverOperator({
  op,
  argv = process.argv.slice(2),
  env = process.env,
  query,
  now = new Date(),
  wrapUser,
  listOwners,
  setBarrier,
  setRollout,
  historyReady,
  generationAvailable = true,
} = {}) {
  const snapshot = await readOperatorSnapshot(query)
  const target = admissionOrThrow({
    op,
    argv,
    identity: snapshot.identity,
    database: snapshot.database,
    env,
  })
  if (!ledgerApplied(snapshot.ledger)) {
    throw fail('ledger', 'migration ledger is not 0003-0013')
  }
  if (snapshot.triggerEnabled !== 'O') {
    throw fail('trigger', 'legacy write barrier trigger is not enabled')
  }
  if (!executionAllowed(target, env, argv, op)) {
    throw fail(
      'not_executable',
      target === 'primary'
        ? `${op} is prepared but not executable in this phase`
        : `${op} is not executable on this target`,
    )
  }

  const authorizePrimary = target === 'primary'
  const primaryExecuteAuthorized = authorizePrimary
  const barrierState = snapshot.barrier
    ? { source: 'db', frozen: Boolean(snapshot.barrier.frozen), epoch: Number(snapshot.barrier.epoch) || 0 }
    : { source: 'absent', frozen: false, epoch: 0 }

  if (op === 'freeze') {
    const attest = parseBackupAttest(argv)
    const backup = verifyBackupAttest({
      attest,
      argv,
      identity: snapshot.identity,
      database: snapshot.database,
      now,
    })
    if (barrierState.frozen) {
      throw fail('already_frozen', 'legacy barrier is already frozen; inspect epoch before retrying')
    }
    if (snapshot.writes || snapshot.ui) {
      throw fail('rollout', 'freeze requires V2 writes and UI to remain off')
    }
    const result = await setBarrier({
      frozen: true,
      reason: target === 'synthetic' ? 'synthetic_cutover_freeze' : 'primary_cutover_freeze',
      authorizePrimary,
      primaryExecuteAuthorized,
    })
    return {
      ok: true,
      op,
      target,
      retried: false,
      backup,
      barrier: result,
      downtime: recoveryNotes().freezeDowntime,
    }
  }

  if (op === 'wrap' || op === 'reconcile') {
    wrapPreconditions(barrierState)
    if (snapshot.writes || snapshot.ui) {
      throw fail('rollout', 'wrap/reconcile requires V2 writes and UI to remain off')
    }
    const owners = op === 'wrap'
      ? [argValue(argv, '--user-id=')]
      : await listOwners()
    const results = []
    for (const userId of owners) {
      try {
        const wrapped = await wrapUser(userId, {
          writesQuiesced: true,
          authorizePrimary,
          primaryExecuteAuthorized,
        })
        results.push({
          owner: ownerHash(userId),
          complete: wrapped.complete,
          state: wrapped.state,
          sourceCount: wrapped.sourceCount,
          mappedCount: wrapped.mappedCount,
        })
        if (!wrapped.complete) {
          throw fail('reconcile_incomplete', `owner ${ownerHash(userId)} failed reconciliation`)
        }
      } catch (error) {
        throw fail(
          error.code || 'wrap_failed',
          `owner ${ownerHash(userId)}: ${String(error.message || error).slice(0, 180)}`,
        )
      }
    }
    const ready = await historyReady()
    return {
      ok: true,
      op,
      target,
      owners: results.length,
      historyReady: ready,
      results,
    }
  }

  if (op === 'writesOn') {
    const ready = await historyReady()
    writesOnPreconditions({
      historyReady: ready,
      frozen: barrierState.frozen,
      generationAvailable,
    })
    if (snapshot.writes) {
      return { ok: true, op, target, already: true, writes: true, historyReady: ready }
    }
    const rows = await setRollout({
      writes: true,
      reason: target === 'synthetic' ? 'synthetic_v2_writes' : 'primary_v2_writes',
      authorizePrimary,
      primaryExecuteAuthorized,
    })
    return { ok: true, op, target, already: false, rows, historyReady: ready }
  }

  if (op === 'uiOn') {
    const ready = await historyReady()
    uiOnPreconditions({ historyReady: ready, writes: snapshot.writes })
    if (snapshot.ui) {
      return { ok: true, op, target, already: true, ui: true, historyReady: ready }
    }
    const rows = await setRollout({
      ui: true,
      reason: target === 'synthetic' ? 'synthetic_v2_ui' : 'primary_v2_ui',
      authorizePrimary,
      primaryExecuteAuthorized,
    })
    return { ok: true, op, target, already: false, rows, historyReady: ready }
  }

  if (op === 'emergencyDisable') {
    const rows = await setRollout({
      writes: false,
      ui: false,
      reason: target === 'synthetic' ? 'synthetic_v2_emergency_disable' : 'primary_v2_emergency_disable',
      authorizePrimary,
      primaryExecuteAuthorized,
    })
    return {
      ok: true,
      op,
      target,
      rows,
      unfrozen: false,
      note: 'V2 bits off. Barrier left frozen. Do not restore a Neon backup. Do not unfreeze.',
    }
  }

  throw fail('unknown_op', `unknown operator ${op}`)
}

function recoveryNotes() {
  return {
    freezeDowntime:
      'Authenticated legacy POST /api/chat/send returns 503 history_save_in_progress while frozen. Guest Send is independent. Unsent drafts stay in the composer. Do not unfreeze after migrated wraps exist.',
    barrierInvariant: BARRIER_RECOVERY_INVARIANT,
    generationSeparate:
      'parle_ops_controls v2_generation read_only is independent emergency generation disablement and must not be used as a substitute for V2 write/UI bits.',
    noDestructiveRestore:
      'Recovery keeps 0011+0012 and a barrier-aware build. Do not delete chat_memory, unwrap, or deploy a barrier-unaware SHA.',
    sendingDecisionTree:
      'If freeze is on and V2 writes are off, authenticated Send is down. Restore sending only by (1) completing wrap+writes+PARLE_V2_WRITES=1, or (2) unfreezing ONLY if no migrated wraps and no V2 live rows exist. After any migrated wrap or V2 live message, never unfreeze.',
  }
}

module.exports = {
  OPS,
  EXPECTED_LEDGER,
  PRIMARY_DATABASE,
  SYNTHETIC_DATABASE,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  ownerHash,
  flagPresent,
  argValue,
  enabledPrimaryExecuteOp,
  assertNoUnsafeCli,
  classifyTarget,
  verifyBackupAttest,
  assertPreparedNotExecutable,
  admissionOrThrow,
  executionAllowed,
  wrapPreconditions,
  writesOnPreconditions,
  uiOnPreconditions,
  runCutoverOperator,
  readOperatorSnapshot,
  recoveryNotes,
}

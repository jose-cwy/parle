/**
 * Fail-closed primary cutover operators. This phase prepares authorization
 * and verification only. PRIMARY_CUTOVER_EXECUTE_ENABLED stays false, so no
 * primary mutation path can run even with matching flags.
 */
const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
} = require('../../scripts/rehearsalEnv')
const { BARRIER_RECOVERY_INVARIANT } = require('./legacyWriteBarrier')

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

function assertNoUnsafeCli(argv = []) {
  if (argv.some((item) => String(item).startsWith('--database-url='))) {
    throw new Error('refusing --database-url; operators use the process DATABASE_URL only')
  }
  if (flagPresent(argv, '--retry-failed') || flagPresent(argv, '--allow-destructive')) {
    throw new Error('refusing retry or destructive flags on primary cutover operators')
  }
}

function assertIdentity(identity = {}) {
  if (identity.project_id !== EXPECTED_PROJECT_ID) {
    throw new Error('unexpected Neon project')
  }
  if (identity.branch_id !== PRIMARY_BRANCH_ID) {
    throw new Error('refusing primary operator: not the audited primary branch')
  }
}

function assertPreparedNotExecutable(op, argv = [], identity = {}) {
  const spec = OPS[op]
  if (!spec) throw new Error(`unknown operator ${op}`)
  assertNoUnsafeCli(argv)
  assertIdentity(identity)
  if (!flagPresent(argv, spec.authorizeFlag)) {
    throw new Error(`missing ${spec.authorizeFlag}`)
  }
  if (!flagPresent(argv, spec.executeFlag)) {
    throw new Error(`missing ${spec.executeFlag}`)
  }
  if (op === 'freeze' && !flagPresent(argv, spec.confirmFlag)) {
    throw new Error('missing --confirm-legacy-send-downtime')
  }
  if (!PRIMARY_CUTOVER_EXECUTE_ENABLED) {
    throw new Error(`${spec.id} is prepared but not executable in this phase`)
  }
  throw new Error(`${spec.id} execute flag is set but primary mutation is still prohibited`)
}

function wrapPreconditions(barrier = {}) {
  if (!(barrier.source === 'db' && barrier.frozen === true)) {
    throw new Error('genuine wrap requires a frozen legacy write barrier')
  }
}

function writesOnPreconditions({ historyReady } = {}) {
  if (historyReady !== true) {
    throw new Error('V2 writes require full wrap reconciliation')
  }
}

function uiOnPreconditions({ historyReady, writes } = {}) {
  if (writes !== true) {
    throw new Error('V2 UI requires writes to be enabled')
  }
  if (historyReady !== true) {
    throw new Error('V2 UI requires full wrap reconciliation')
  }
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
  }
}

module.exports = {
  OPS,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  assertNoUnsafeCli,
  assertIdentity,
  assertPreparedNotExecutable,
  wrapPreconditions,
  writesOnPreconditions,
  uiOnPreconditions,
  recoveryNotes,
}

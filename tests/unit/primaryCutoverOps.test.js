const test = require('node:test')
const assert = require('node:assert/strict')
const {
  OPS,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  assertPreparedNotExecutable,
  wrapPreconditions,
  writesOnPreconditions,
  uiOnPreconditions,
  recoveryNotes,
} = require('../../lib/parle/primaryCutoverOps')
const { PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('../../scripts/rehearsalEnv')

const primary = { project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }
const rehearsal = { project_id: EXPECTED_PROJECT_ID, branch_id: 'br-rough-lab-apixtzmm' }

function flags(op) {
  const spec = OPS[op]
  const extra = op === 'freeze' ? [spec.confirmFlag] : []
  return [spec.authorizeFlag, spec.executeFlag, ...extra]
}

test('primary execute remains disabled even with matching authorization flags', () => {
  assert.equal(PRIMARY_CUTOVER_EXECUTE_ENABLED, false)
  for (const op of Object.keys(OPS)) {
    assert.throws(
      () => assertPreparedNotExecutable(op, flags(op), primary),
      /prepared but not executable in this phase/,
    )
  }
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
    /refusing primary operator/,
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

test('wrap and UI activation preconditions stay fail-closed', () => {
  assert.throws(() => wrapPreconditions({ source: 'db', frozen: false }), /frozen/)
  wrapPreconditions({ source: 'db', frozen: true })
  assert.throws(() => writesOnPreconditions({ historyReady: false }), /reconciliation/)
  writesOnPreconditions({ historyReady: true })
  assert.throws(() => uiOnPreconditions({ historyReady: true, writes: false }), /writes/)
  assert.throws(() => uiOnPreconditions({ historyReady: false, writes: true }), /reconciliation/)
  uiOnPreconditions({ historyReady: true, writes: true })
  const notes = recoveryNotes()
  assert.match(notes.freezeDowntime, /503/)
  assert.match(notes.generationSeparate, /read_only/)
  assert.match(notes.noDestructiveRestore, /0011/)
})

#!/usr/bin/env node
/**
 * Rehearsal operator for V2 write/UI rollout bits.
 * Default refuses the audited primary. Does not freeze or wrap.
 */
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('./rehearsalEnv')

loadEnvLocal()

const authorizePrimary = process.argv.includes('--authorize-primary-v2-writes')
if (!authorizePrimary && process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../lib/db')
const { setV2Rollout } = require('../lib/parle/v2Rollout')

function flagValue(onFlag, offFlag) {
  const on = process.argv.includes(onFlag)
  const off = process.argv.includes(offFlag)
  if (on && off) throw new Error(`pass only one of ${onFlag} or ${offFlag}`)
  if (on) return true
  if (off) return false
  return undefined
}

async function main() {
  const writes = flagValue('--writes-on', '--writes-off')
  const ui = flagValue('--ui-on', '--ui-off')
  if (writes === undefined && ui === undefined) {
    throw new Error('pass --writes-on|--writes-off and/or --ui-on|--ui-off')
  }
  const ident = await db.query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  const row = ident.rows[0] || {}
  if (row.project_id !== EXPECTED_PROJECT_ID) {
    throw new Error('unexpected project')
  }
  if (row.branch_id === PRIMARY_BRANCH_ID || authorizePrimary) {
    const { assertPreparedNotExecutable } = require('../lib/parle/primaryCutoverOps')
    const op = process.argv.includes('--writes-off') && !process.argv.includes('--writes-on')
      ? 'emergencyDisable'
      : process.argv.includes('--ui-on')
        ? 'uiOn'
        : 'writesOn'
    assertPreparedNotExecutable(op, process.argv, row)
  }
  if (row.branch_id !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error(`refusing branch ${row.branch_id}`)
  }
  const result = await setV2Rollout({
    writes,
    ui,
    reason: 'rehearsal_rollout',
  })
  console.log(JSON.stringify({ branch_id: row.branch_id, rows: result.map((item) => ({
    key: item.key,
    enabled: item.enabled,
    epoch: item.epoch,
  })) }))
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 200))
  process.exit(1)
})

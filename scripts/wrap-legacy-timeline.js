#!/usr/bin/env node
/**
 * Owner-scoped wrap-copy operator. Default refuses primary.
 * Requires the database barrier to be frozen before marking migrated.
 */
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('./rehearsalEnv')

loadEnvLocal()

const authorizePrimary = process.argv.includes('--authorize-primary-wrap')
if (!authorizePrimary && process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../lib/db')
const { readLegacyWriteStatus } = require('../lib/parle/legacyWriteBarrier')
const { wrapUserLegacyTimeline } = require('../lib/parle/legacyWrapCopy')

function argValue(prefix) {
  const raw = process.argv.find((item) => item.startsWith(prefix))
  return raw ? raw.slice(prefix.length) : null
}

async function main() {
  const userId = argValue('--user-id=')
  if (!userId) throw new Error('--user-id=<uuid> is required')
  const ident = await db.query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  const row = ident.rows[0] || {}
  if (row.project_id !== EXPECTED_PROJECT_ID) throw new Error('unexpected project')
  if (row.branch_id === PRIMARY_BRANCH_ID) {
    throw new Error('refusing primary wrap-copy (not authorized in this phase)')
  }
  if (row.branch_id !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error(`refusing branch ${row.branch_id}`)
  }
  if (authorizePrimary) {
    throw new Error('primary wrap authorization is not executable in this phase')
  }
  const barrier = await readLegacyWriteStatus()
  if (!(barrier.source === 'db' && barrier.frozen === true)) {
    throw new Error('refusing wrap-copy while legacy writes are not frozen')
  }
  const result = await wrapUserLegacyTimeline(userId, { writesQuiesced: true })
  console.log(JSON.stringify({
    branch_id: row.branch_id,
    userId: result.userId,
    complete: result.complete,
    state: result.state,
    mappedCount: result.mappedCount,
    unmappedCount: result.unmappedCount,
  }))
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 200))
  process.exit(1)
})

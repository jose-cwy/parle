const test = require('node:test')
const assert = require('node:assert/strict')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { CURRENT_REHEARSAL_BRANCH } = require('../../scripts/rehearsalEnv')

loadEnvLocal()
if (process.env.REHEARSAL_DATABASE_URL) {
  process.env.DATABASE_URL = process.env.REHEARSAL_DATABASE_URL
}

const db = require('../../lib/db')
const { v2WritesAllowed, setV2Rollout } = require('../../lib/parle/v2Rollout')

test('rehearsal V2 writes need env flag and enabled rollout row', async () => {
  const ident = await db.query(`
    SELECT current_setting('neon.branch_id', true) AS branch_id
  `)
  if (ident.rows[0].branch_id !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error(`expected rehearsal ${CURRENT_REHEARSAL_BRANCH}`)
  }
  await setV2Rollout({ writes: false, reason: 'int-off' })
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)
  assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), false)
  await setV2Rollout({ writes: true, reason: 'int-on' })
  try {
    assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '1' } }), true)
    assert.equal(await v2WritesAllowed({ env: { ...process.env, PARLE_V2_WRITES: '' } }), false)
  } finally {
    await setV2Rollout({ writes: false, reason: 'int-reset' })
  }
})

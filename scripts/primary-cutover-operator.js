#!/usr/bin/env node
/**
 * Cutover operator CLI. Primary execution stays disabled unless this process
 * is given --enable-primary-execute=<op> matching --op=, plus authorize/execute
 * flags. Env PRIMARY_CUTOVER_EXECUTE_ENABLED never authorizes. Synthetic-local
 * execution is allowed only on the throwaway loopback cluster.
 * Never rewrites DATABASE_URL. Never retries. Never restores a backup.
 */
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const {
  OPS,
  argValue,
  runCutoverOperator,
} = require('../lib/parle/primaryCutoverOps')

loadEnvLocal()

function opFromArgv(argv) {
  return argValue(argv, '--op=')
}

async function main() {
  const argv = process.argv.slice(2)
  const op = opFromArgv(argv)
  if (!op || !OPS[op]) {
    throw new Error(`pass --op=${Object.keys(OPS).join('|')}`)
  }
  const db = require('../lib/db')
  const { setLegacyWriteBarrier } = require('../lib/parle/legacyWriteBarrier')
  const {
    wrapUserLegacyTimeline,
    listEligibleOwners,
  } = require('../lib/parle/legacyWrapCopy')
  const { setV2Rollout, legacyHistoryReadyForUi } = require('../lib/parle/v2Rollout')
  const { publicGenerationSnapshot } = require('../lib/parle/v2GenerationControl')
  const generation = await publicGenerationSnapshot()
  const result = await runCutoverOperator({
    op,
    argv,
    query: (text, params) => db.query(text, params),
    wrapUser: (userId, options) => wrapUserLegacyTimeline(userId, options),
    listOwners: () => listEligibleOwners(),
    setBarrier: (options) => setLegacyWriteBarrier(options),
    setRollout: (options) => setV2Rollout(options),
    historyReady: () => legacyHistoryReadyForUi((text, params) => db.query(text, params)),
    generationAvailable: generation.available !== false,
  })
  console.log(JSON.stringify(result))
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    error: String(error.code || 'operator_error'),
    message: String(error.message || error).slice(0, 240),
  }))
  process.exit(1)
})

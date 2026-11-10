#!/usr/bin/env node
/**
 * Primary cutover operator CLI. This phase only validates flags and identity.
 * It never mutates. It never rewrites DATABASE_URL. It never retries.
 */
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { OPS, assertPreparedNotExecutable } = require('../lib/parle/primaryCutoverOps')

loadEnvLocal()

function opFromArgv(argv) {
  const raw = argv.find((item) => item.startsWith('--op='))
  return raw ? raw.slice('--op='.length) : null
}

async function readIdentity() {
  const db = require('../lib/db')
  const ident = await db.query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  return ident.rows[0] || {}
}

async function main() {
  const argv = process.argv.slice(2)
  const op = opFromArgv(argv)
  if (!op || !OPS[op]) {
    throw new Error(`pass --op=${Object.keys(OPS).join('|')}`)
  }
  const identity = await readIdentity()
  assertPreparedNotExecutable(op, argv, identity)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

#!/usr/bin/env node
/** Reset isolated synthetic guest usage rows after local verification exhausted the cap. */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

async function reset(url, label) {
  assertIsolatedDatabaseUrl(url, { purpose: 'p44-reset-guest-usage' })
  const client = new Client({ connectionString: url, ssl: false })
  await client.connect()
  const result = await client.query('DELETE FROM usage_tracking WHERE is_guest = true')
  await client.end()
  process.stdout.write(`${label} deleted ${result.rowCount}\n`)
}

async function main() {
  const audit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.cache', 'p41-audit-runtime.json'), 'utf8'))
  const tmpPath = path.join(os.tmpdir(), 'parle-synth-runtime.json')
  const tmp = fs.existsSync(tmpPath) ? JSON.parse(fs.readFileSync(tmpPath, 'utf8')) : null
  await reset(audit.databaseUrl, 'audit')
  if (tmp?.databaseUrl && tmp.databaseUrl !== audit.databaseUrl) {
    await reset(tmp.databaseUrl, 'tmp')
  }
}

main().catch((error) => {
  console.error(String(error.message || error))
  process.exit(1)
})

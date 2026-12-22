#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

async function main() {
  const audit = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '..', '..', '.cache', 'p41-audit-runtime.json'), 'utf8'))
  assertIsolatedDatabaseUrl(audit.databaseUrl, { purpose: 'p44-guest-usage-count' })
  const client = new Client({ connectionString: audit.databaseUrl, ssl: false })
  await client.connect()
  const result = await client.query(
    "SELECT COUNT(*)::int AS rows, COALESCE(SUM(message_count),0)::int AS messages FROM usage_tracking WHERE is_guest = true",
  )
  await client.end()
  process.stdout.write(`${JSON.stringify(result.rows[0])}\n`)
}

main().catch((error) => {
  console.error(String(error.message || error))
  process.exit(1)
})

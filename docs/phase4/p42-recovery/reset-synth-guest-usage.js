const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p42-recovery-guest-usage-reset' })
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const before = await client.query('SELECT COUNT(*)::int AS n, COALESCE(SUM(message_count),0)::int AS used FROM usage_tracking')
  await client.query('DELETE FROM usage_tracking')
  const after = await client.query('SELECT COUNT(*)::int AS n FROM usage_tracking')
  await client.end()
  const out = {
    generatedAt: new Date().toISOString(),
    host: isolated.host,
    local: isolated.local,
    rowsBefore: before.rows[0].n,
    usedBefore: before.rows[0].used,
    rowsAfter: after.rows[0].n,
    note: 'Reset isolated synthetic guest/user usage counters so remaining browser checks were not blocked by earlier audit traffic.',
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'guest-usage-reset.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

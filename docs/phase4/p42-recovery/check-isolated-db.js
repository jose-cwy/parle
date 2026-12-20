const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { SYNTHETIC_LOCAL_BRANCH_ID } = require('../../../scripts/rehearsalEnv')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p42-recovery-db-check' })
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  try {
    const ident = await client.query(
      "SELECT current_setting('neon.branch_id', true) AS branch_id, current_setting('neon.project_id', true) AS project_id",
    )
    const cols = await client.query(
      "SELECT column_name FROM information_schema.columns WHERE table_name='users' AND column_name IN ('preferred_name','preferred_name_source') ORDER BY 1",
    )
    const mig = await client.query(
      "SELECT version, status FROM schema_migrations WHERE version LIKE '0017%' OR version LIKE '0018%' ORDER BY 1",
    )
    const chapters = await client.query("SELECT to_regclass('public.parle_chapters') AS chapters")
    const out = {
      generatedAt: new Date().toISOString(),
      origin: runtime.origin,
      hostLocal: true,
      branchId: ident.rows[0].branch_id,
      syntheticBranchMatch: ident.rows[0].branch_id === SYNTHETIC_LOCAL_BRANCH_ID,
      userCols: cols.rows.map((row) => row.column_name),
      migrations: mig.rows,
      chaptersTable: Boolean(chapters.rows[0].chapters),
    }
    fs.writeFileSync(path.join(__dirname, 'evidence', 'isolated-db.json'), JSON.stringify(out, null, 2))
    process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

const fs = require('fs')
const os = require('os')
const path = require('path')
const crypto = require('crypto')
const { spawnSync } = require('child_process')
const { Client } = require('pg')
const {
  EXPECTED_PROJECT_ID,
  SYNTHETIC_LOCAL_BRANCH_ID,
} = require('../../scripts/rehearsalEnv')

function findPgBin() {
  const roots = [
    path.join('C:\\Program Files\\PostgreSQL\\17\\bin'),
    path.join('C:\\Program Files\\PostgreSQL\\16\\bin'),
    path.join('C:\\Program Files\\PostgreSQL\\15\\bin'),
  ]
  for (const dir of roots) {
    if (fs.existsSync(path.join(dir, 'initdb.exe')) && fs.existsSync(path.join(dir, 'pg_ctl.exe'))) {
      return dir
    }
  }
  throw new Error('local PostgreSQL bin not found')
}

function run(bin, args, opts = {}) {
  const result = spawnSync(bin, args, {
    encoding: 'utf8',
    windowsHide: true,
    env: { ...process.env, PATH: `${path.dirname(bin)}${path.delimiter}${process.env.PATH || ''}` },
    ...opts,
  })
  if (result.status !== 0) {
    throw new Error(`${path.basename(bin)} failed`)
  }
  return result
}

async function applySql(client, filePath) {
  const sql = fs.readFileSync(filePath, 'utf8')
  await client.query(sql)
}

async function startSyntheticCluster({ persistRoot, keepOnStop } = {}) {
  process.env.PARLE_REQUIRE_SYNTHETIC_DB = '1'
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  const bin = findPgBin()
  const root = persistRoot || fs.mkdtempSync(path.join(os.tmpdir(), 'parle-synth-'))
  if (persistRoot) fs.mkdirSync(persistRoot, { recursive: true })
  const dataDir = path.join(root, 'data')
  const existing = fs.existsSync(path.join(dataDir, 'PG_VERSION'))
  const logFile = path.join(root, 'pg.log')
  const portFile = path.join(root, 'pg.port')
  const port = existing && fs.existsSync(portFile)
    ? Number(fs.readFileSync(portFile, 'utf8'))
    : 20000 + (process.pid % 20000)
  if (!Number.isFinite(port) || port < 1024) throw new Error('invalid persist port')
  fs.writeFileSync(portFile, String(port))
  const initdb = path.join(bin, 'initdb.exe')
  const pgctl = path.join(bin, 'pg_ctl.exe')
  const pgEnv = { ...process.env, PATH: `${bin}${path.delimiter}${process.env.PATH || ''}` }
  if (!existing) try {
    run(initdb, [
      '-D',
      dataDir,
      '-U',
      'parle',
      '-A',
      'trust',
      '--encoding=UTF8',
      '--no-locale',
    ], { env: pgEnv })
  } catch {
    run(initdb, [
      '-D',
      dataDir,
      '-U',
      'parle',
      '-A',
      'trust',
      '--encoding=UTF8',
    ], { env: pgEnv })
  }
  const started = spawnSync(
    pgctl,
    ['-D', dataDir, '-l', logFile, '-o', `-p ${port} -h 127.0.0.1`, 'start'],
    { encoding: 'utf8', windowsHide: true, timeout: 20000, env: pgEnv },
  )
  if (started.status !== 0) {
    const status = spawnSync(
      pgctl,
      ['-D', dataDir, 'status'],
      { encoding: 'utf8', windowsHide: true, timeout: 10000, env: pgEnv },
    )
    if (status.status !== 0) {
      throw new Error('pg_ctl start failed')
    }
  }
  async function stop() {
    spawnSync(pgctl, ['-D', dataDir, '-m', 'fast', 'stop'], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 15000,
      env: pgEnv,
    })
    if (!keepOnStop && !persistRoot) fs.rmSync(root, { recursive: true, force: true })
  }
  const adminUrl = `postgresql://parle@127.0.0.1:${port}/postgres`
  const dbUrl = `postgresql://parle@127.0.0.1:${port}/parle_synth`
  require('../../lib/parle/assertIsolatedDatabase').assertIsolatedDatabaseUrl(dbUrl, { purpose: 'synthetic' })
  const keyPath = path.join(root, 'encryption.key')
  let key = crypto.randomBytes(32).toString('base64')
  if (existing && fs.existsSync(keyPath)) key = fs.readFileSync(keyPath, 'utf8').trim()
  else fs.writeFileSync(keyPath, key)
  try {
  if (!existing) {
  const admin = new Client({ connectionString: adminUrl, ssl: false })
  await admin.connect()
  try {
    await admin.query('CREATE DATABASE parle_synth OWNER parle')
  } finally {
    await admin.end()
  }
  }
  const client = new Client({ connectionString: dbUrl, ssl: false })
  await client.connect()
  try {
    await client.query(`SELECT set_config('neon.project_id', $1, false)`, [EXPECTED_PROJECT_ID])
    await client.query(`SELECT set_config('neon.branch_id', $1, false)`, [SYNTHETIC_LOCAL_BRANCH_ID])
    if (!existing) {
    await client.query(`ALTER DATABASE parle_synth SET neon.project_id = '${EXPECTED_PROJECT_ID}'`)
    await client.query(`ALTER DATABASE parle_synth SET neon.branch_id = '${SYNTHETIC_LOCAL_BRANCH_ID}'`)
    const repo = path.join(__dirname, '..', '..')
    const schemaPath = path.join(repo, 'database', 'schema.sql')
    const schema = fs.readFileSync(schemaPath, 'utf8')
    const wrapMarker = '-- V2-D.1 wrap-copy tracking'
    const wrapAt = schema.indexOf(wrapMarker)
    if (wrapAt < 0) throw new Error('schema wrap marker missing')
    await client.query(schema.slice(0, wrapAt))
    await client.query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_chat_memory_id_user ON chat_memory (id, user_id)`)
    await client.query(
      `CREATE UNIQUE INDEX IF NOT EXISTS idx_conversation_messages_id_convo_user
       ON conversation_messages (id, conversation_id, user_id)`,
    )
    await client.query(schema.slice(wrapAt))
    const migrations = [
      '0003_phase3_analytics.sql',
      '0004_auth_identities.sql',
      '0005_conversations_v2.sql',
      '0006_conversation_lease_token.sql',
      '0007_legacy_wrap_migration.sql',
      '0008_legacy_wrap_origin_triggers.sql',
      '0009_timeline_revision.sql',
      '0010_parle_ops_controls.sql',
      '0011_legacy_write_barrier.sql',
      '0012_chat_memory_write_guard.sql',
      '0013_parle_v2_rollout.sql',
      '0014_parle_moments.sql',
      '0015_generation_usage.sql',
      '0016_guest_import_moments.sql',
      '0017_memory_lifecycle.sql',
      '0018_parle_chapters.sql',
      '0019_preferred_name_source.sql',
    ]
    for (const name of migrations) {
      await applySql(client, path.join(repo, 'database', 'migrations', name))
      await client.query(
        `INSERT INTO schema_migrations (version, checksum, applied_at, status)
         VALUES ($1, $2, now(), 'applied')
         ON CONFLICT (version) DO UPDATE
           SET status = 'applied', checksum = EXCLUDED.checksum, applied_at = now()`,
        [name, `synthetic:${name}`],
      )
    }
    await client.query(
      `UPDATE parle_v2_rollout
       SET enabled = TRUE, epoch = epoch + 1, reason = 'synthetic_dev', updated_at = now()
       WHERE key IN ('writes', 'ui')`,
    )
    }
    await applySql(client, path.join(__dirname, '..', '..', 'database', 'migrations', '0019_preferred_name_source.sql'))
  } finally {
    await client.end()
  }
  return {
    url: dbUrl,
    port,
    dataDir,
    root,
    pgctl,
    key,
    stop,
  }
  } catch (error) {
    await stop()
    throw error
  }
}

module.exports = {
  findPgBin,
  startSyntheticCluster,
}

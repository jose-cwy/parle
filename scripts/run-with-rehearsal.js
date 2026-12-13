/**
 * Run a command with DATABASE_URL forced to REHEARSAL_DATABASE_URL.
 * Refuses to start unless the Neon branch is the verified development child.
 * Never prints connection strings.
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { Client } = require('pg')
const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  CURRENT_REHEARSAL_BRANCH,
  EXPIRED_REHEARSAL_BRANCHES,
  applyRehearsalEncryptionKey,
} = require('./rehearsalEnv')

const REQUIRED_BRANCH = CURRENT_REHEARSAL_BRANCH

function rehearsalLocalVars() {
  const envPath = path.join(__dirname, '..', '.env.local')
  const raw = fs.readFileSync(envPath, 'utf8')
  const vars = {}
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed || trimmed.startsWith('#')) continue
    const eq = trimmed.indexOf('=')
    if (eq <= 0) continue
    const key = trimmed.slice(0, eq).trim()
    let value = trimmed.slice(eq + 1).trim()
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1)
    }
    vars[key] = value
  }
  if (!vars.REHEARSAL_DATABASE_URL) {
    throw new Error('REHEARSAL_DATABASE_URL missing from .env.local')
  }
  return vars
}

function keyLooksPresent(value) {
  const raw = String(value || '')
  if (!raw) return false
  if (/dummy|placeholder|not-used|sk-not/i.test(raw)) return false
  return true
}

function overlayLocalRuntimeSecrets(local, env) {
  if (keyLooksPresent(local.OPENAI_API_KEY)) {
    env.OPENAI_API_KEY = local.OPENAI_API_KEY
  }
  if (local.OPENAI_MODEL) env.OPENAI_MODEL = local.OPENAI_MODEL
  if (local.OPENAI_VISION_MODEL) env.OPENAI_VISION_MODEL = local.OPENAI_VISION_MODEL
  if (local.OPENAI_STREAM_TIMEOUT_MS) env.OPENAI_STREAM_TIMEOUT_MS = local.OPENAI_STREAM_TIMEOUT_MS
}

function rehearsalUrl() {
  return rehearsalLocalVars().REHEARSAL_DATABASE_URL
}

async function assertBranch(url) {
  const client = new Client({
    connectionString: url,
    ssl: { rejectUnauthorized: true },
  })
  await client.connect()
  try {
    const result = await client.query(`
      select current_setting('neon.project_id', true) as project_id,
             current_setting('neon.branch_id', true) as branch_id
    `)
    const row = result.rows[0] || {}
    if (row.project_id !== EXPECTED_PROJECT_ID) {
      throw new Error(`unexpected project ${row.project_id}`)
    }
    if (row.branch_id === PRIMARY_BRANCH_ID || EXPIRED_REHEARSAL_BRANCHES.includes(row.branch_id)) {
      throw new Error(`refusing primary/old rehearsal branch ${row.branch_id}`)
    }
    if (row.branch_id !== REQUIRED_BRANCH) {
      throw new Error(`refusing unverified branch ${row.branch_id}`)
    }
    process.stderr.write(`REHEARSAL_IDENTITY=${row.branch_id}\n`)
  } finally {
    await client.end().catch(() => {})
  }
}

async function main() {
  const extraEnv = {}
  const command = []
  for (const arg of process.argv.slice(2)) {
    if (arg.startsWith('--env:')) {
      const eq = arg.indexOf('=', 6)
      if (eq > 6) extraEnv[arg.slice(6, eq)] = arg.slice(eq + 1)
    } else {
      command.push(arg)
    }
  }
  if (!command.length) {
    throw new Error('usage: node scripts/run-with-rehearsal.js [--env:KEY=val] <cmd>...')
  }
  const local = rehearsalLocalVars()
  const url = local.REHEARSAL_DATABASE_URL
  await assertBranch(url)
  const childEnv = {
    ...process.env,
    DATABASE_URL: url,
    REHEARSAL_DATABASE_URL: url,
    REHEARSAL_DATA_ENCRYPTION_KEY: local.REHEARSAL_DATA_ENCRYPTION_KEY || process.env.REHEARSAL_DATA_ENCRYPTION_KEY,
    ...extraEnv,
  }
  applyRehearsalEncryptionKey(childEnv)
  overlayLocalRuntimeSecrets(local, childEnv)
  const child = spawn(command[0], command.slice(1), {
    cwd: path.join(__dirname, '..'),
    env: childEnv,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  child.on('exit', (code, signal) => {
    process.exit(signal ? 1 : code == null ? 1 : code)
  })
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 200))
  process.exit(1)
})

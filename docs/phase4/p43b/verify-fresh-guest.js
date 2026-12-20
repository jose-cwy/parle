#!/usr/bin/env node
/**
 * Fresh synthetic migrate, then ordinary guest-send with runtime schema creation removed.
 * Isolated local cluster only. Stubbed replies. Never Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { spawn, spawnSync } = require('child_process')
const { Client } = require('pg')
const { startSyntheticCluster } = require('../../../tests/helpers/syntheticLocalDb')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { decrypt } = require('../../../lib/security/encryption')
const { request, uniqueIp } = require('../../../lib/parle/eval/nodeHttp')

const PORT = 3221
const ORIGIN = `http://127.0.0.1:${PORT}`
const persistRoot = path.join(__dirname, '..', '..', '..', '.cache', 'p43b-fresh-cluster')
const mediaRoot = path.join(persistRoot, 'chapters-media')
const OUT = path.join(__dirname, 'evidence', 'fresh-guest.json')
const TEMP_RUNTIME = path.join(os.tmpdir(), 'parle-synth-runtime.json')

function waitForHealth(timeoutMs = 180_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    let inflight = false
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('fresh next did not become ready'))
        return
      }
      if (inflight) {
        setTimeout(tick, 500)
        return
      }
      inflight = true
      const req = http.get(`${ORIGIN}/api/health`, (res) => {
        inflight = false
        res.resume()
        if (res.statusCode === 200) resolve()
        else setTimeout(tick, 800)
      })
      req.on('error', () => {
        inflight = false
        setTimeout(tick, 800)
      })
      req.setTimeout(12_000, () => req.destroy())
    }
    tick()
  })
}

async function main() {
  const previousRuntime = fs.existsSync(TEMP_RUNTIME) ? fs.readFileSync(TEMP_RUNTIME, 'utf8') : null
  if (fs.existsSync(persistRoot)) {
    fs.rmSync(persistRoot, { recursive: true, force: true })
  }
  fs.mkdirSync(mediaRoot, { recursive: true })
  const cluster = await startSyntheticCluster({ persistRoot, keepOnStop: true })
  assertIsolatedDatabaseUrl(cluster.url, { purpose: 'p43b-fresh' })

  const inspect = new Client({ connectionString: cluster.url, ssl: false })
  await inspect.connect()
  let schema
  try {
    const tables = await inspect.query(
      `SELECT table_name FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name IN ('anonymous_sessions', 'anonymous_messages')
       ORDER BY table_name`,
    )
    const ident = await inspect.query("SELECT current_setting('neon.branch_id', true) AS branch_id")
    schema = {
      tables: tables.rows.map((row) => row.table_name),
      branchId: ident.rows[0].branch_id,
    }
  } finally {
    await inspect.end()
  }
  if (schema.tables.length !== 2) {
    throw new Error(`fresh migrate missing guest tables: ${JSON.stringify(schema)}`)
  }

  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    PARLE_SYNTHETIC_LOCAL: '1',
    PARLE_V2_WRITES: '1',
    NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
    DATA_ENCRYPTION_KEY: cluster.key,
    CHAPTERS_MEDIA_ROOT: mediaRoot,
    DATABASE_SSL: 'false',
    NODE_ENV: 'development',
    PORT: String(PORT),
    APP_URL: ORIGIN,
    PARLE_V2_SKIP_DAILY: '1',
    OPENAI_API_KEY: 'sk-not-used-p43b-fresh',
    PARLE_V2_TEST_STUB: '1',
    PARLE_SESSION_END_STUB: '1',
    PARLE_HIDDEN_THINK: 'off',
    PARLE_SESSION_SUMMARY_GENERATE: 'off',
    PARLE_SESSION_SUMMARY_INJECT: 'off',
    PARLE_RELATIONSHIP_LEARNING: '0',
    NEXT_DIST_DIR: '.cache/p43b-fresh',
  }
  delete env.REHEARSAL_DATABASE_URL

  const seed = spawnSync(process.execPath, ['scripts/seed-test-users.js'], {
    cwd: path.join(__dirname, '..', '..', '..'),
    env,
    encoding: 'utf8',
  })
  if (seed.status !== 0) {
    throw new Error(`fresh seed failed: ${seed.stderr || seed.stdout}`)
  }

  const child = spawn(
    process.execPath,
    [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
    { cwd: path.join(__dirname, '..', '..', '..'), env, stdio: 'ignore' },
  )

  const evidence = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    schema,
    contactedNeon: false,
  }

  try {
    await waitForHealth()
    const token = `p43b-fresh-${Date.now()}`
    const guest = await request(ORIGIN, '/api/chat/guest-send', {
      method: 'POST',
      headers: { 'x-forwarded-for': uniqueIp('192.0.2') },
      body: {
        text: 'Fresh migrate guest check from Riley, phone 555-010-2299',
        modeId: 'cross',
        sessionToken: token,
        messages: [],
      },
    })
    process.env.DATA_ENCRYPTION_KEY = cluster.key
    const client = new Client({ connectionString: cluster.url, ssl: false })
    await client.connect()
    let stored
    try {
      const session = await client.query('SELECT message_count, training_eligible FROM anonymous_sessions WHERE session_token = $1', [
        token,
      ])
      const messages = await client.query(
        'SELECT role, content FROM anonymous_messages WHERE session_token = $1 ORDER BY created_at',
        [token],
      )
      stored = {
        session: session.rows[0] || null,
        messages: messages.rows.map((row) => ({ role: row.role, content: decrypt(row.content) })),
      }
    } finally {
      await client.end()
    }
    evidence.guestSendStatus = guest.status
    evidence.guestBodyPreview = String(guest.body || '').slice(0, 180)
    evidence.stored = stored
    if (guest.status !== 200) throw new Error(`fresh guest-send status ${guest.status}`)
    if (!stored.session || stored.messages.length < 1) {
      throw new Error(`fresh guest records missing: ${JSON.stringify(stored)}`)
    }
    const user = stored.messages.find((row) => row.role === 'user')
    if (!user || !/Riley/.test(user.content) || !/\[phone\]/.test(user.content)) {
      throw new Error(`fresh guest scrub mismatch: ${JSON.stringify(user)}`)
    }
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
    process.stdout.write(`${JSON.stringify(evidence, null, 2)}\n`)
  } finally {
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
    await cluster.stop()
    if (previousRuntime) fs.writeFileSync(TEMP_RUNTIME, previousRuntime)
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 400))
  process.exit(1)
})

#!/usr/bin/env node
/**
 * Isolated next start for P4.4 production-mode measurement.
 * Chat provider calls are not stubbed in production NODE_ENV; journeys that
 * send messages must intercept provider routes. Never Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

const PORT = Number(process.env.P44_HTTP_PORT || 3222)
const ORIGIN = `http://127.0.0.1:${PORT}`
const distDir = process.env.P44_DIST_DIR || '.cache/p44-build'
const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p44-start' })

const persistRoot = path.join(__dirname, '..', '..', '..', '.cache', 'p41-audit-cluster')
const mediaRoot = process.env.CHAPTERS_MEDIA_ROOT || path.join(persistRoot, 'chapters-media')

function waitForHealth(timeoutMs = 120_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    let inflight = false
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('next start did not become ready'))
        return
      }
      if (inflight) {
        setTimeout(tick, 400)
        return
      }
      inflight = true
      const req = http.get(`${ORIGIN}/api/health`, (res) => {
        inflight = false
        res.resume()
        if (res.statusCode === 200) resolve()
        else setTimeout(tick, 500)
      })
      req.on('error', () => {
        inflight = false
        setTimeout(tick, 500)
      })
    }
    tick()
  })
}

const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: runtime.databaseUrl,
  DATA_ENCRYPTION_KEY: runtime.encryptionKey,
  DATABASE_SSL: 'false',
  OPENAI_API_KEY: 'sk-not-used-p44-start',
  PARLE_SYNTHETIC_LOCAL: '1',
  PARLE_REQUIRE_SYNTHETIC_DB: '1',
  PARLE_V2_WRITES: '1',
  NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
  CHAPTERS_MEDIA_ROOT: mediaRoot,
  PORT: String(PORT),
  APP_URL: ORIGIN,
  NEXT_DIST_DIR: distDir,
  PARLE_V2_TEST_STUB: '',
  PARLE_ALLOW_PAID_PROVIDER: '',
}
delete env.REHEARSAL_DATABASE_URL

const child = spawn(
  process.execPath,
  [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'],
  { cwd: path.join(__dirname, '..', '..', '..'), env, stdio: 'inherit' },
)

waitForHealth()
  .then(() => {
    const meta = {
      origin: ORIGIN,
      distDir,
      pid: child.pid,
      startedAt: new Date().toISOString(),
      mode: 'next-start',
      stub: false,
    }
    fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
    fs.writeFileSync(path.join(__dirname, 'evidence', 'prod-runtime.json'), JSON.stringify(meta, null, 2))
    process.stdout.write(`P44_READY ${ORIGIN}\n`)
  })
  .catch((error) => {
    console.error(String(error.message || error))
    child.kill('SIGTERM')
    process.exit(1)
  })

function shutdown() {
  try {
    child.kill('SIGTERM')
  } catch {
    /* ignore */
  }
  process.exit(0)
}
process.on('SIGINT', shutdown)
process.on('SIGTERM', shutdown)

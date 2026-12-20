#!/usr/bin/env node
/**
 * Default local development: synthetic Postgres + Next.
 * Never uses Neon, never reads DATABASE_URL from .env.local, never uses paid provider keys.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { spawn, spawnSync } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

loadEnvLocal()

const PORT = Number(process.env.PORT || process.env.P1_HTTP_PORT || 3000)
const ORIGIN = `http://127.0.0.1:${PORT}`
const persistRoot = process.env.PARLE_LOCAL_PERSIST_ROOT || path.join(__dirname, '..', '.cache', 'local-dev-cluster')
const mediaRoot = process.env.CHAPTERS_MEDIA_ROOT || path.join(persistRoot, 'chapters-media')

function waitForHealth(timeoutMs = 180_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    let inflight = false
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('next did not become ready'))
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
        resolve()
      })
      req.on('error', () => {
        inflight = false
        setTimeout(tick, 800)
      })
      req.setTimeout(12_000, () => {
        req.destroy()
      })
    }
    tick()
  })
}

;(async () => {
  fs.mkdirSync(persistRoot, { recursive: true })
  fs.mkdirSync(mediaRoot, { recursive: true })
  const cluster = await startSyntheticCluster({ persistRoot, keepOnStop: true })
  require('../lib/parle/assertIsolatedDatabase').assertIsolatedDatabaseUrl(cluster.url, { purpose: 'local-dev-serve' })
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    PARLE_SYNTHETIC_LOCAL: '1',
    PARLE_REQUIRE_SYNTHETIC_DB: '1',
    PARLE_V2_WRITES: '1',
    NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
    DATA_ENCRYPTION_KEY: cluster.key,
    CHAPTERS_MEDIA_ROOT: mediaRoot,
    DATABASE_SSL: 'false',
    NODE_ENV: 'development',
    PORT: String(PORT),
    APP_URL: ORIGIN,
    PARLE_V2_SKIP_DAILY: '1',
    OPENAI_API_KEY: 'sk-not-used-local-dev',
    PARLE_V2_TEST_STUB: '1',
    PARLE_SESSION_END_STUB: '1',
    PARLE_HIDDEN_THINK: 'off',
    PARLE_SESSION_SUMMARY_GENERATE: 'off',
    PARLE_SESSION_SUMMARY_INJECT: 'off',
    PARLE_RELATIONSHIP_LEARNING: '0',
  }
  delete env.REHEARSAL_DATABASE_URL
  delete env.PARLE_ALLOW_REMOTE_DATABASE
  delete env.PARLE_ALLOW_PAID_PROVIDER

  const seed = spawnSync(process.execPath, ['scripts/seed-test-users.js'], {
    cwd: path.join(__dirname, '..'),
    env,
    encoding: 'utf8',
  })
  process.stdout.write(seed.stdout || '')
  if (seed.status !== 0) {
    await cluster.stop()
    throw new Error('seed-test-users failed')
  }

  const child = spawn(
    process.execPath,
    [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
    { cwd: path.join(__dirname, '..'), env, stdio: 'inherit' },
  )

  const shutdown = async () => {
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
    await cluster.stop()
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)

  await waitForHealth()
  fs.writeFileSync(
    path.join(os.tmpdir(), 'parle-synth-runtime.json'),
    JSON.stringify({
      origin: ORIGIN,
      databaseUrl: cluster.url,
      encryptionKey: cluster.key,
      mediaRoot,
      startedAt: new Date().toISOString(),
      stub: true,
    }, null, 2),
  )
  console.log(`LOCAL_DEV_READY ${ORIGIN}`)
})().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

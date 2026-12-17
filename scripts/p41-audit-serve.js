#!/usr/bin/env node
/**
 * Isolated Next + synthetic Postgres for P4.1 continuation.
 * Deterministic V2 stub, dummy OpenAI key, summaries off. Never Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { spawn, spawnSync } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

loadEnvLocal()

const PORT = Number(process.env.P1_HTTP_PORT || 3220)
const ORIGIN = `http://127.0.0.1:${PORT}`
const persistRoot = process.env.P1_SYNTH_PERSIST_ROOT || path.join(__dirname, '..', '.cache', 'p41-audit-cluster')
const mediaRoot = process.env.CHAPTERS_MEDIA_ROOT || path.join(persistRoot, 'chapters-media')
const runtimeMeta = process.env.PARLE_WRITE_RUNTIME_META || path.join(__dirname, '..', '.cache', 'p41-audit-runtime.json')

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
  require('../lib/parle/assertIsolatedDatabase').assertIsolatedDatabaseUrl(cluster.url, { purpose: 'p41-audit-serve' })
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
    OPENAI_API_KEY: 'sk-not-used-p41-audit',
    PARLE_V2_TEST_STUB: '1',
    PARLE_SESSION_END_STUB: '1',
    PARLE_HIDDEN_THINK: 'off',
    PARLE_SESSION_SUMMARY_GENERATE: 'off',
    PARLE_SESSION_SUMMARY_INJECT: 'off',
    PARLE_RELATIONSHIP_LEARNING: '0',
    NEXT_DIST_DIR: process.env.NEXT_DIST_DIR || '.cache/p41-cont',
  }
  delete env.REHEARSAL_DATABASE_URL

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
  const meta = {
    origin: ORIGIN,
    databaseUrl: cluster.url,
    encryptionKey: cluster.key,
    mediaRoot,
    pid: child.pid,
    startedAt: new Date().toISOString(),
    stub: true,
  }
  fs.writeFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), JSON.stringify(meta, null, 2))
  fs.mkdirSync(path.dirname(runtimeMeta), { recursive: true })
  fs.writeFileSync(runtimeMeta, JSON.stringify(meta, null, 2))
  console.log(`P1_READY ${ORIGIN}`)
})().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

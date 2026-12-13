#!/usr/bin/env node
/**
 * Start synthetic local Postgres + Next for P1.1 browser verification.
 * Never uses Neon. Prints only P1_READY and the origin.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const { spawn, spawnSync } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

loadEnvLocal()
const PORT = Number(process.env.P1_HTTP_PORT || 3065)
const ORIGIN = `http://127.0.0.1:${PORT}`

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
  const persistRoot = process.env.P1_SYNTH_PERSIST_ROOT
  const cluster = await startSyntheticCluster(
    persistRoot ? { persistRoot, keepOnStop: true } : {},
  )
  require('../lib/parle/assertIsolatedDatabase').assertIsolatedDatabaseUrl(cluster.url, { purpose: 'p1-dev-serve' })
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    PARLE_SYNTHETIC_LOCAL: '1',
    PARLE_V2_WRITES: '1',
    NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
    DATA_ENCRYPTION_KEY: cluster.key,
    CHAPTERS_MEDIA_ROOT: process.env.CHAPTERS_MEDIA_ROOT || path.join(cluster.root || cluster.dataDir, 'chapters-media'),
    DATABASE_SSL: 'false',
    NODE_ENV: 'development',
    PORT: String(PORT),
    APP_URL: ORIGIN,
    PARLE_V2_SKIP_DAILY: '1',
  }
  delete env.REHEARSAL_DATABASE_URL
  delete env.PARLE_V2_TEST_STUB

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
      mediaRoot: env.CHAPTERS_MEDIA_ROOT,
      startedAt: new Date().toISOString(),
    }, null, 2),
  )
  if (process.env.PARLE_WRITE_RUNTIME_META) {
    const fs = require('fs')
    fs.mkdirSync(require('path').dirname(process.env.PARLE_WRITE_RUNTIME_META), { recursive: true })
    fs.writeFileSync(
      process.env.PARLE_WRITE_RUNTIME_META,
      JSON.stringify(
        {
          origin: ORIGIN,
          databaseUrl: cluster.url,
          encryptionKey: cluster.key,
          mediaRoot: env.CHAPTERS_MEDIA_ROOT,
          pid: child.pid,
          startedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
    )
  }
  console.log(`P1_READY ${ORIGIN}`)
  if (!persistRoot) child.on('exit', shutdown)
})().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

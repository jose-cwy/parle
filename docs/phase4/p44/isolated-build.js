#!/usr/bin/env node
/**
 * Isolated production-mode Next build for P4.4.
 * Does not print connection strings or credentials.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p44-build' })
const distDir = process.env.P44_DIST_DIR || '.cache/p44-build'

const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: runtime.databaseUrl,
  DATA_ENCRYPTION_KEY: runtime.encryptionKey,
  DATABASE_SSL: 'false',
  OPENAI_API_KEY: 'sk-not-used-p44-build',
  PARLE_ALLOW_REMOTE_DATABASE: '',
  PARLE_ALLOW_PAID_PROVIDER: '',
  PARLE_V2_TEST_STUB: '',
  PARLE_V2_WRITES: '1',
  NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
  NEXT_DIST_DIR: distDir,
}
delete env.REHEARSAL_DATABASE_URL

const result = spawnSync(
  process.execPath,
  [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'build'],
  {
    cwd: path.join(__dirname, '..', '..', '..'),
    env,
    encoding: 'utf8',
  },
)

const log = `${result.stdout || ''}${result.stderr || ''}`
fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'logs', `next-build-${path.basename(distDir)}.txt`), log)
const summary = {
  generatedAt: new Date().toISOString(),
  host: isolated.host,
  hostLocal: isolated.local,
  distDir,
  status: result.status,
  compiled: /Compiled successfully/.test(log),
  contactedNeon: false,
}
fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'evidence', `next-build-${path.basename(distDir)}.json`), JSON.stringify(summary, null, 2))
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
process.exit(result.status === 0 && summary.compiled ? 0 : 1)

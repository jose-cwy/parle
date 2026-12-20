#!/usr/bin/env node
/**
 * Production-mode Next build using isolated local configuration.
 * Does not print connection strings or credentials.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p43-build' })

const env = {
  ...process.env,
  NODE_ENV: 'production',
  DATABASE_URL: runtime.databaseUrl,
  DATA_ENCRYPTION_KEY: runtime.encryptionKey,
  DATABASE_SSL: 'false',
  OPENAI_API_KEY: 'sk-not-used-p43-build',
  PARLE_ALLOW_REMOTE_DATABASE: '',
  PARLE_ALLOW_PAID_PROVIDER: '',
  PARLE_V2_TEST_STUB: '',
  NEXT_DIST_DIR: '.cache/p43-build',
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
fs.writeFileSync(path.join(__dirname, 'logs', 'next-build.txt'), log)
const summary = {
  generatedAt: new Date().toISOString(),
  host: isolated.host,
  hostLocal: isolated.local,
  distDir: '.cache/p43-build',
  status: result.status,
  compiled: /Compiled successfully/.test(log),
  contactedNeon: false,
}
fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'evidence', 'next-build.json'), JSON.stringify(summary, null, 2))
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
process.exit(result.status === 0 && summary.compiled ? 0 : 1)

#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { spawnSync } = require('child_process')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p44-int' })

const files = [
  'tests/unit/p14cIdempotency.int.test.js',
  'tests/unit/p36Moments.int.test.js',
  'tests/unit/p37c3Chapters.int.test.js',
  'tests/unit/p33MemoryControl.int.test.js',
  'tests/unit/p37bJournal.int.test.js',
]

const env = {
  ...process.env,
  DATABASE_URL: runtime.databaseUrl,
  DATA_ENCRYPTION_KEY: runtime.encryptionKey,
  DATABASE_SSL: 'false',
  PARLE_SYNTHETIC_LOCAL: '1',
  PARLE_REQUIRE_SYNTHETIC_DB: '1',
  PARLE_ALLOW_REMOTE_DATABASE: '',
  OPENAI_API_KEY: 'sk-not-used-p44-int',
  PARLE_V2_SKIP_DAILY: '1',
}

const result = spawnSync(process.execPath, ['--test', '--test-concurrency=1', ...files], {
  cwd: path.join(__dirname, '..', '..', '..'),
  env,
  encoding: 'utf8',
})
const log = `${result.stdout || ''}${result.stderr || ''}`
fs.mkdirSync(path.join(__dirname, 'logs'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'logs', 'unit-int.txt'), log)
const summary = {
  tests: Number((/# tests (\d+)/.exec(log) || [])[1] || 0),
  pass: Number((/# pass (\d+)/.exec(log) || [])[1] || 0),
  fail: Number((/# fail (\d+)/.exec(log) || [])[1] || 0),
  skip: Number((/# skipped (\d+)/.exec(log) || [])[1] || 0),
  status: result.status,
}
fs.writeFileSync(path.join(__dirname, 'evidence', 'unit-int.json'), JSON.stringify(summary, null, 2))
process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
process.exit(result.status === 0 ? 0 : 1)

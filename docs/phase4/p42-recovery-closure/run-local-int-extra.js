#!/usr/bin/env node
/**
 * Run locally executable integration tests on a separate synthetic cluster.
 * Does not use Neon, rehearsal URLs, or the live audit persist cluster.
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { startSyntheticCluster } = require('../../../tests/helpers/syntheticLocalDb')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

const ROOT = path.join(__dirname, '..', '..', '..')
const FILES = [
  'tests/unit/chatMemoryTruncate.int.test.js',
  'tests/unit/conversationsArchive.int.test.js',
  'tests/unit/conversationsV2.int.test.js',
  'tests/unit/journeyH.providerHarness.int.test.js',
  'tests/unit/legacyHistory.int.test.js',
  'tests/unit/legacyWrapMigration.int.test.js',
  'tests/unit/v2GenerationControl.int.test.js',
  'tests/unit/v2GenerationControl.staleCache.int.test.js',
  'tests/unit/v2Recovery.int.test.js',
  'tests/unit/primaryCutoverOperator.int.test.js',
  'tests/unit/syntheticCutover.int.test.js',
]

async function main() {
  const cluster = await startSyntheticCluster()
  try {
    const isolated = assertIsolatedDatabaseUrl(cluster.url, { purpose: 'p42-r2-int-extra' })
    const env = {
      ...process.env,
      DATABASE_URL: cluster.url,
      DATA_ENCRYPTION_KEY: cluster.key,
      DATABASE_SSL: 'false',
      PARLE_SYNTHETIC_LOCAL: '1',
      PARLE_REQUIRE_SYNTHETIC_DB: '1',
      PARLE_ALLOW_REMOTE_DATABASE: '',
      REHEARSAL_DATABASE_URL: '',
      JWT_SECRET: process.env.JWT_SECRET || 'p42-r2-local-int-secret',
      OPENAI_API_KEY: 'sk-not-used-local-int',
    }
    const result = spawnSync(
      process.execPath,
      ['--test', '--test-concurrency=1', ...FILES, '--test-reporter=tap'],
      { cwd: ROOT, env, encoding: 'utf8' },
    )
    const log = `${result.stdout || ''}${result.stderr || ''}`
    fs.writeFileSync(path.join(__dirname, 'logs', 'unit-int-local-extra.txt'), log)
    const summary = {
      generatedAt: new Date().toISOString(),
      host: isolated.host,
      hostLocal: isolated.local,
      status: result.status,
      tests: Number((/# tests (\d+)/.exec(log) || [])[1] || 0),
      pass: Number((/# pass (\d+)/.exec(log) || [])[1] || 0),
      fail: Number((/# fail (\d+)/.exec(log) || [])[1] || 0),
      skip: Number((/# skipped (\d+)/.exec(log) || [])[1] || 0),
      contactedNeon: false,
    }
    fs.writeFileSync(path.join(__dirname, 'evidence', 'unit-int-local-extra.json'), JSON.stringify(summary, null, 2))
    process.stdout.write(`${JSON.stringify(summary, null, 2)}\n`)
    process.exit(result.status === 0 ? 0 : 1)
  } finally {
    await cluster.stop()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

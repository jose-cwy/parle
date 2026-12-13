#!/usr/bin/env node
/** Fetch a Neon connection string in-process and fingerprint without printing secrets. */
const { spawnSync } = require('child_process')
const { loadEnvLocal } = require('./rehearsalEnv')

loadEnvLocal()

const branchId = process.argv.find((item) => item.startsWith('--branch='))?.slice('--branch='.length)
if (!branchId) throw new Error('pass --branch=')

const result = spawnSync(
  'npx',
  [
    '--yes',
    'neonctl',
    'connection-string',
    branchId,
    '--project-id',
    'little-truth-88273418',
    '--database-name',
    'neondb',
  ],
  { encoding: 'utf8', windowsHide: true, shell: true },
)
if (result.status !== 0) {
  console.error(String(result.stderr || result.stdout || 'connection-string failed').slice(0, 200))
  process.exit(1)
}
const url = String(result.stdout || '')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .reverse()
  .find((line) => /^postgres(ql)?:\/\//i.test(line))
if (!url) {
  console.error('no connection string returned')
  process.exit(1)
}
process.env.DATABASE_URL = url
process.argv = [process.argv[0], process.argv[1], `--expect-branch=${branchId}`]
require('./_pre_v2_freeze_fingerprint.js')

#!/usr/bin/env node
/**
 * Demonstrate local fail-closed database and paid-provider safeguards.
 * Uses a fake Neon hostname only. Does not connect.
 */
const { spawnSync } = require('child_process')
const path = require('path')

const root = path.join(__dirname, '..', '..', '..')
const fakeNeon = 'postgresql://user:secret@ep-example.us-east-1.aws.neon.tech/neondb?sslmode=require'

function run(label, env, source) {
  const result = spawnSync(process.execPath, ['-e', source], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, ...env },
  })
  return {
    label,
    status: result.status,
    stdout: String(result.stdout || '').trim(),
    stderr: String(result.stderr || '').trim().slice(0, 240),
  }
}

const dbRefuse = run(
  'development refuses fake Neon before pool connect',
  {
    NODE_ENV: 'development',
    DATABASE_URL: fakeNeon,
    PARLE_ALLOW_REMOTE_DATABASE: '',
    PARLE_REQUIRE_SYNTHETIC_DB: '',
    PARLE_SYNTHETIC_LOCAL: '',
  },
  `
    try {
      require('./lib/db').query('SELECT 1')
      console.log('CONNECTED')
      process.exit(2)
    } catch (error) {
      console.log(error.code || error.message)
      process.exit(error.code === 'ISOLATED_DB_REMOTE' ? 0 : 1)
    }
  `,
)

const paidRefuse = run(
  'development does not adopt .env.local paid key',
  {
    NODE_ENV: 'development',
    PARLE_ALLOW_PAID_PROVIDER: '',
  },
  `
    const fs = require('fs')
    const path = require('path')
    const { resolveApiKey, apiKeyStatus } = require('./lib/openai')
    const envPath = path.join(process.cwd(), '.env.local')
    let local = ''
    if (fs.existsSync(envPath)) {
      const line = fs.readFileSync(envPath, 'utf8').split(/\\r?\\n/).find((row) => row.startsWith('OPENAI_API_KEY='))
      if (line) local = line.slice('OPENAI_API_KEY='.length).trim().replace(/^['"]|['"]$/g, '')
    }
    process.env.OPENAI_API_KEY = local || 'sk-dummy-local-only'
    const resolved = resolveApiKey()
    const leaked = Boolean(local) && resolved === local && apiKeyStatus(local) === 'present'
    console.log(JSON.stringify({
      localKeyPresent: apiKeyStatus(local) === 'present',
      resolvedStatus: apiKeyStatus(resolved),
      leakedLocalPaidKey: leaked,
    }))
    process.exit(leaked ? 2 : 0)
  `,
)

const out = {
  generatedAt: new Date().toISOString(),
  contactedNeon: false,
  contactedProduction: false,
  dbRefuse,
  paidRefuse,
  pass: dbRefuse.status === 0 && paidRefuse.status === 0 && !/CONNECTED/.test(dbRefuse.stdout),
}
process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
process.exit(out.pass ? 0 : 1)

const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { loadEnvLocal } = require('../../helpers/loadEnvLocal')
const { signToken } = require('../../../lib/auth')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

loadEnvLocal()

const RUNTIME_PATH = process.env.PARLE_RUNTIME_JSON || path.join(os.tmpdir(), 'parle-synth-runtime.json')

function loadRuntime() {
  if (!fs.existsSync(RUNTIME_PATH)) {
    throw new Error('missing parle-synth-runtime.json; start scripts/p1-dev-serve.js')
  }
  const runtime = JSON.parse(fs.readFileSync(RUNTIME_PATH, 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p38b-e2e' })
  if (runtime.encryptionKey) {
    process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  }
  return runtime
}

async function withSynthClient(fn) {
  const runtime = loadRuntime()
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  try {
    return await fn(client, runtime)
  } finally {
    await client.end()
  }
}

async function cookieLogin(page, email) {
  const runtime = loadRuntime()
  const row = await withSynthClient(async (client) => {
    const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [email])
    return found.rows[0]
  })
  if (!row) throw new Error(`no user ${email}`)
  const token = signToken({ id: row.id, email: row.email })
  const origin = process.env.PLAYWRIGHT_BASE_URL || runtime.origin || 'http://127.0.0.1:3188'
  await page.context().addCookies([{ name: 'hs_session', value: token, url: origin }])
  return { ...row, runtime }
}

module.exports = {
  RUNTIME_PATH,
  loadRuntime,
  withSynthClient,
  cookieLogin,
}

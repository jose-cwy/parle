#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { encrypt } = require('../../../lib/security/encryption')
const { emptyProfile, createFact } = require('../../../lib/parle/livingProfileCore')
const { namedKey } = require('../../../lib/parle/livingMemoryOps')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p43b-p33b-seed' })
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const kendra = createFact({
    category: 'situation',
    key: namedKey('Kendra'),
    text: 'Someone you talk about as Kendra.',
    confidence: 0.8,
  })
  kendra.count = 3
  const mei = createFact({
    category: 'situation',
    key: namedKey('Mei'),
    text: 'Someone you talk about as Mei.',
    confidence: 0.8,
  })
  mei.count = 3
  const profile = { ...emptyProfile(), facts: [kendra, mei], deletedKeys: [] }
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  try {
    const user = await client.query(`SELECT id FROM users WHERE email = 'testuser_a@parle.test'`)
    if (!user.rows[0]) throw new Error('missing testuser_a')
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [user.rows[0].id, encrypt(JSON.stringify(profile))],
    )
    await client.query(
      `UPDATE users SET memory_enabled = TRUE, last_session_summary = $2 WHERE id = $1`,
      [user.rows[0].id, encrypt('They talked about Kendra on the rooftop.')],
    )
    process.stdout.write(JSON.stringify({ seeded: true, userId: user.rows[0].id }) + '\n')
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(String(error.message || error))
  process.exit(1)
})

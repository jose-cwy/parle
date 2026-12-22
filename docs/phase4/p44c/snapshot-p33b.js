#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { Client } = require('pg')
const os = require('os')
const { decrypt } = require('../../../lib/security/encryption')
const { EMAIL } = require('../../../tests/e2e/helpers/seedP33bLivingProfile')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const user = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL])
  const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [user.rows[0].id])
  const profile = JSON.parse(decrypt(row.rows[0].payload))
  const out = {
    generatedAt: new Date().toISOString(),
    email: EMAIL,
    userId: user.rows[0].id,
    facts: (profile.facts || []).map((fact) => ({ key: fact.key, text: fact.text })),
    deletedKeys: profile.deletedKeys || [],
    kendraPresent: (profile.facts || []).some((fact) => /kendra/i.test(fact.text || fact.key)),
    meiPresent: (profile.facts || []).some((fact) => /mei/i.test(fact.text || fact.key)),
    kendraTombstone: (profile.deletedKeys || []).some((item) => /kendra/i.test(item.id || item)),
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'p33b-after-deletion.json'), JSON.stringify(out, null, 2))
  console.log(JSON.stringify(out, null, 2))
  await client.end()
  if (out.kendraPresent || !out.meiPresent || !out.kendraTombstone) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

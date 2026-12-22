const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')
const { encrypt, decrypt } = require('../../../lib/security/encryption')
const { emptyProfile, createFact, mergeExtractedFacts } = require('../../../lib/parle/livingProfileCore')
const { namedKey } = require('../../../lib/parle/livingMemoryOps')
const { saveLivingProfile, loadLivingProfile } = require('../../../lib/parle/livingProfile')

const EMAIL = 'testuser_p33b@parle.test'
const PASSWORD = 'TestPassword123!'

function loadRuntime() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p33b-seed' })
  if (!isolated.local) throw new Error('p33b seed database is not local')
  process.env.DATABASE_URL = runtime.databaseUrl
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  return runtime
}

function seedProfile() {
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
  return { ...emptyProfile(), facts: [kendra, mei], deletedKeys: [] }
}

async function withClient(runtime, fn) {
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  try {
    return await fn(client)
  } finally {
    await client.end()
  }
}

async function seedP33bLivingProfile() {
  const runtime = loadRuntime()
  const hash = await bcrypt.hash(PASSWORD, 10)
  const user = await withClient(runtime, async (client) => {
    const existing = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL])
    if (existing.rows[0]) {
      await client.query(
        `UPDATE users
         SET password = $2,
             preferred_name = 'p33b',
             memory_enabled = TRUE,
             personalisation_enabled = TRUE,
             email_verified_at = COALESCE(email_verified_at, now())
         WHERE id = $1`,
        [existing.rows[0].id, hash],
      )
      return existing.rows[0]
    }
    const inserted = await client.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p33b', TRUE, TRUE, FALSE, now())
       RETURNING id, email`,
      [EMAIL, hash],
    )
    return inserted.rows[0]
  })

  const profile = seedProfile()
  const payload = encrypt(JSON.stringify(profile))
  await withClient(runtime, async (client) => {
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [user.id, payload],
    )
  })

  return { email: EMAIL, password: PASSWORD, userId: user.id }
}

async function loadStoredP33bProfile(userId) {
  const runtime = loadRuntime()
  return withClient(runtime, async (client) => {
    const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])
    if (!row.rows[0]) return null
    return JSON.parse(decrypt(row.rows[0].payload))
  })
}

async function assertP33bTombstone(userId) {
  const stored = await loadStoredP33bProfile(userId)
  if (!stored) throw new Error('living profile missing after deletion')
  const kendraGone = !(stored.facts || []).some((fact) => /kendra/i.test(fact.text || fact.key))
  const meiKept = (stored.facts || []).some((fact) => /mei/i.test(fact.text || fact.key))
  const tombstone = (stored.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))
  if (!kendraGone || !meiKept || !tombstone) {
    throw new Error(`stored profile did not record Kendra deletion: ${JSON.stringify(stored)}`)
  }

  const resurrected = mergeExtractedFacts(stored, { people: ['Kendra', 'Mei'] })
  const saved = await saveLivingProfile(userId, resurrected)
  const after = await loadLivingProfile(userId)
  if (!saved?.wrote) throw new Error('could not persist tombstone resurrection attempt')
  if ((after.facts || []).some((fact) => /kendra/i.test(fact.text || fact.key))) {
    throw new Error('Kendra resurrected after tombstone')
  }
  if (!(after.facts || []).some((fact) => /mei/i.test(fact.text || fact.key))) {
    throw new Error('Mei missing after tombstone resurrection attempt')
  }
  if (!(after.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))) {
    throw new Error('Kendra tombstone disappeared after resurrection attempt')
  }
  return { stored, after }
}

module.exports = {
  EMAIL,
  PASSWORD,
  seedP33bLivingProfile,
  loadStoredP33bProfile,
  assertP33bTombstone,
}

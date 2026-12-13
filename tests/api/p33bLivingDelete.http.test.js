const test = require('node:test')
const assert = require('node:assert/strict')
const { Client } = require('pg')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { request, cookieHeader, uniqueIp } = require('../../lib/parle/eval/nodeHttp')
const { emptyProfile, bumpFact } = require('../../lib/parle/livingProfileCore')
const { serializeProfile } = require('../../lib/parle/livingProfile')

loadEnvLocal()

const RUN = process.env.RUN_P33B_HTTP === '1'
const BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:3073'

function twice(profile, args) {
  return bumpFact(bumpFact(profile, args), args)
}

test('P3.3b HTTP DELETE living fact with query string', { skip: !RUN }, async () => {
  const login = await request(BASE, '/api/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp('198.51.100') },
    body: { email: 'testuser_a@parle.test', password: 'TestPassword123!' },
  })
  assert.equal(login.status, 200, String(login.body).slice(0, 200))
  const cookie = cookieHeader(login.cookies)
  const me = await request(BASE, '/api/auth/me', { headers: { Cookie: cookie } })
  const userId = me.json()?.user?.id || me.json()?.id
  assert.ok(userId)

  process.env.DATA_ENCRYPTION_KEY = process.env.P32_ENCRYPTION_KEY || process.env.DATA_ENCRYPTION_KEY
  if (process.env.P32_DATABASE_URL) process.env.DATABASE_URL = process.env.P32_DATABASE_URL
  await require('../../lib/parle/livingProfile').ensureLivingProfileSchema()
  let profile = emptyProfile()
  profile = twice(profile, {
    category: 'situation',
    key: 'person:kendra',
    text: 'Someone you talk about as Kendra.',
    confidence: 0.5,
  })
  profile = twice(profile, {
    category: 'situation',
    key: 'person:mei',
    text: 'Someone you talk about as Mei.',
    confidence: 0.5,
  })
  const kendra = profile.facts.find((f) => f.key === 'person:kendra')
  const payload = serializeProfile(profile)
  const client = new Client({ connectionString: process.env.P32_DATABASE_URL, ssl: false })
  await client.connect()
  try {
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [userId, payload],
    )
  } finally {
    await client.end()
  }

  const listed = await request(BASE, '/api/user/living-profile', { headers: { Cookie: cookie } })
  assert.equal(listed.status, 200)
  assert.match(JSON.stringify(listed.json()), /Kendra/)

  const deleted = await request(BASE, `/api/user/living-profile?id=${encodeURIComponent(kendra.id)}`, {
    method: 'DELETE',
    headers: { Cookie: cookie },
    body: { id: kendra.id },
  })
  assert.equal(deleted.status, 200, String(deleted.body).slice(0, 200))
  assert.doesNotMatch(JSON.stringify(deleted.json()), /Kendra/)
  assert.match(JSON.stringify(deleted.json()), /Mei/)
})

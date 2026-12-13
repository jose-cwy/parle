const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { Client } = require('pg')
const { signToken } = require('../../lib/auth')
const { assertIsolatedDatabaseUrl } = require('../../lib/parle/assertIsolatedDatabase')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()

const ROOT = path.join(__dirname, '../..')
const RUNTIME =
  process.env.PARLE_RUNTIME_JSON || path.join(ROOT, 'eval-results', 'p38b-live', 'http-runtime.json')
const OVER = path.join(ROOT, 'tests/fixtures/p38b/over-length.webm')
const VALID = path.join(ROOT, 'tests/fixtures/p38b/valid-8s.webm')

test('Chapters HTTP rejects over-length media before persistence', async (t) => {
  if (!fs.existsSync(RUNTIME) || !fs.existsSync(OVER)) {
    t.skip('isolated HTTP runtime or over-length fixture not available')
    return
  }
  const runtime = JSON.parse(fs.readFileSync(RUNTIME, 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p38b-chapters-reject' })
  const origin = runtime.origin
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const user = (
    await client.query(
      `SELECT id, email FROM users WHERE lower(email) = lower($1)`,
      [process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'],
    )
  ).rows[0]
  const token = signToken({ id: user.id, email: user.email })
  const cookie = `hs_session=${token}`
  const before = await client.query('SELECT count(*)::int AS n FROM parle_chapters WHERE user_id = $1', [user.id])
  const mediaRoot = runtime.mediaRoot || process.env.CHAPTERS_MEDIA_ROOT
  const beforeFiles = mediaRoot && fs.existsSync(mediaRoot) ? fs.readdirSync(mediaRoot).length : 0

  const overBuf = fs.readFileSync(OVER)
  const rejectRes = await fetch(`${origin}/api/chapters`, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'video/webm',
      'x-parle-chapter-mode': 'video',
      'x-parle-chapter-mime': 'video/webm',
      'x-parle-recorded-at': new Date().toISOString(),
      'x-parle-title': 'over-length-reject',
      'x-parle-idempotency-key': `reject-${Date.now()}`,
    },
    body: overBuf,
  })
  assert.equal(rejectRes.status, 400)
  const rejectBody = await rejectRes.json().catch(() => ({}))
  assert.match(String(rejectBody.error || ''), /five-minute/i)

  const after = await client.query('SELECT count(*)::int AS n FROM parle_chapters WHERE user_id = $1', [user.id])
  assert.equal(after.rows[0].n, before.rows[0].n)
  if (mediaRoot && fs.existsSync(mediaRoot)) {
    const afterFiles = fs.readdirSync(mediaRoot).length
    assert.ok(afterFiles <= beforeFiles + 1)
  }

  const validBuf = fs.readFileSync(VALID)
  const okRes = await fetch(`${origin}/api/chapters`, {
    method: 'POST',
    headers: {
      cookie,
      'content-type': 'video/webm',
      'x-parle-chapter-mode': 'video',
      'x-parle-chapter-mime': 'video/webm',
      'x-parle-recorded-at': new Date().toISOString(),
      'x-parle-title': 'valid-after-reject',
      'x-parle-idempotency-key': `valid-${Date.now()}`,
    },
    body: validBuf,
  })
  assert.equal(okRes.status, 201)
  const created = await okRes.json()
  assert.ok(created.id)
  const row = await client.query('SELECT id FROM parle_chapters WHERE id = $1 AND user_id = $2', [created.id, user.id])
  assert.equal(row.rows.length, 1)
  await client.query('DELETE FROM parle_chapters WHERE id = $1 AND user_id = $2', [created.id, user.id])
  await client.end()
})

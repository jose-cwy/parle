const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const crypto = require('crypto')
const { Client } = require('pg')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()

const RUN = process.env.RUN_P32_HTTP === '1'
const BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:3067'
const EMAIL = 'testuser_a@parle.test'
const PASSWORD = 'TestPassword123!'

function request(path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, BASE)
    const req = http.request(
      url,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: BASE,
          ...headers,
        },
      },
      (res) => {
        const cookies = [].concat(res.headers['set-cookie'] || [])
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            cookies,
            body: data,
            json: () => {
              try {
                return JSON.parse(data)
              } catch {
                return null
              }
            },
          })
        })
      },
    )
    req.on('error', reject)
    req.setTimeout(90_000, () => req.destroy(new Error('timeout')))
    if (body) req.write(JSON.stringify(body))
    req.end()
  })
}

function cookieHeader(cookies) {
  return cookies
    .map((item) => String(item).split(';')[0])
    .filter(Boolean)
    .join('; ')
}

test('P3.2 HTTP V2 conversation then session-end persists encrypted memory', { skip: !RUN }, async () => {
  const guest = await request('/api/chat/session-end', {
    method: 'POST',
    body: { sessionId: crypto.randomUUID(), conversationId: crypto.randomUUID() },
  })
  assert.equal(guest.status, 401)

  const login = await request('/api/auth/login', {
    method: 'POST',
    body: { email: EMAIL, password: PASSWORD },
  })
  assert.equal(login.status, 200, String(login.body).slice(0, 300))
  const cookie = cookieHeader(login.cookies)

  await request('/api/user/settings', {
    method: 'PATCH',
    headers: { Cookie: cookie },
    body: { memory_enabled: true, personalisation_enabled: true },
  })

  const created = await request('/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: { modeId: 'cross' },
  })
  assert.equal(created.status, 201, String(created.body).slice(0, 300))
  const conversationId = created.json().conversation.id

  const send = await request(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: {
      text: 'I keep thinking about Kendra on the rooftop',
      modeId: 'cross',
      idempotencyKey: `p32-${Date.now()}`,
      testStub: 'ok',
    },
  })
  assert.equal(send.status, 200, send.body.slice(0, 300))

  const sessionId = crypto.randomUUID()
  const ended = await request('/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: {
      sessionId,
      conversationId,
      message_count: 2,
      transcript: 'FORGED transcript about Zara the poison name',
      final_mode: 'Cross-mode',
    },
  })
  assert.equal(ended.status, 200, String(ended.body).slice(0, 300))
  assert.equal(ended.json()?.ok, true)

  const context = await request('/api/chat/context', { headers: { Cookie: cookie } })
  assert.equal(context.status, 200)
  assert.equal(context.json()?.memory_enabled, true)
  assert.equal(context.json()?.has_last_session_summary, true)

  const databaseUrl = process.env.P32_DATABASE_URL
  const key = process.env.P32_ENCRYPTION_KEY
  if (databaseUrl && key) {
    process.env.DATA_ENCRYPTION_KEY = key
    const { decrypt } = require('../../lib/security/encryption')
    const client = new Client({ connectionString: databaseUrl, ssl: false })
    await client.connect()
    try {
      const me = await request('/api/auth/me', { headers: { Cookie: cookie } })
      const userId = me.json()?.user?.id || me.json()?.id
      const row = await client.query(
        `SELECT last_session_summary FROM users WHERE id = $1`,
        [userId],
      )
      const plain = decrypt(row.rows[0].last_session_summary)
      assert.match(plain, /Kendra/)
      assert.doesNotMatch(plain, /Zara/)
      assert.match(row.rows[0].last_session_summary, /^enc:v1:/)
    } finally {
      await client.end()
    }
  }

  const created2 = await request('/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: { modeId: 'cross' },
  })
  const nextId = created2.json().conversation.id
  const follow = await request(`/api/conversations/${nextId}/messages`, {
    method: 'POST',
    headers: { Cookie: cookie, 'x-parle-prompt-identity': '1' },
    body: {
      text: 'do you remember who I mentioned last time?',
      modeId: 'cross',
      idempotencyKey: `p32-follow-${Date.now()}`,
    },
  })
  assert.ok([200, 201].includes(follow.status), String(follow.body).slice(0, 200))

  await request('/api/user/settings', {
    method: 'PATCH',
    headers: { Cookie: cookie },
    body: { memory_enabled: false },
  })
  const offEnd = await request('/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: {
      sessionId: crypto.randomUUID(),
      conversationId: nextId,
      transcript: 'should not extract',
    },
  })
  assert.equal(offEnd.status, 200)
  assert.equal(offEnd.json()?.skipped, 'memory_off')
})

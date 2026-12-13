const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const crypto = require('crypto')
const bcrypt = require('bcryptjs')
const jwt = require('jsonwebtoken')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function request(server, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const addr = server.address()
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: addr.port,
        path,
        method,
        headers: {
          'Content-Type': 'application/json',
          ...headers,
        },
      },
      (res) => {
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve({
            status: res.statusCode,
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
    if (body) req.write(JSON.stringify(body))
    req.end()
  })
}

test('P3.3e HTTP stubbed session-end, guest 401, memory-off, cross-account', async (t) => {
  const cluster = await startSyntheticCluster()
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.JWT_SECRET = 'p33e-http-jwt'

  t.after(async () => {
    try {
      await require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
  })

  const db = require('../../lib/db')
  const { encrypt } = require('../../lib/security/encryption')
  const { runSessionEnd } = require('../../lib/parle/sessionEndMemory')
  const { clearLastSessionSummary, getLastSessionSummary } = require('../../lib/parle/preferences')
  const { updateUserSettings } = require('../../lib/parle/userSettings')
  const { ensureLivingProfileSchema } = require('../../lib/parle/livingProfile')
  await ensureLivingProfileSchema()

  const password = await bcrypt.hash('p33e-http', 4)
  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'a', TRUE, TRUE, FALSE, now()) RETURNING id`,
      [`p33e-http-a-${Date.now()}@parle.test`, password],
    )
  ).rows[0].id
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'b', TRUE, TRUE, FALSE, now()) RETURNING id`,
      [`p33e-http-b-${Date.now()}@parle.test`, password],
    )
  ).rows[0].id
  const convo = (
    await db.query(
      `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
       VALUES ($1, 'cross', 'live', 'active', now()) RETURNING id`,
      [userA],
    )
  ).rows[0].id
  await db.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3)`,
    [convo, userA, encrypt('I keep thinking about Kendra')],
  )

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const chunks = []
    for await (const chunk of req) chunks.push(chunk)
    let body = {}
    try {
      body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')
    } catch {
      body = {}
    }
    const cookie = String(req.headers.cookie || '')
    const token = cookie.split('hs_session=')[1]?.split(';')[0]
    const send = (status, json) => {
      res.statusCode = status
      res.setHeader('Content-Type', 'application/json')
      res.end(JSON.stringify(json))
    }
    if (!token) return send(401, { error: 'unauthorized' })
    let payload
    try {
      payload = jwt.verify(token, process.env.JWT_SECRET)
    } catch {
      return send(401, { error: 'unauthorized' })
    }
    const userId = payload.id
    try {
      if (req.method === 'POST' && url.pathname === '/api/chat/session-end') {
        const result = await runSessionEnd({ userId, body })
        return send(200, { ok: true, skipped: result?.skipped || null })
      }
      if (req.method === 'DELETE' && url.pathname === '/api/user/last-session-summary') {
        const data = await clearLastSessionSummary(userId)
        return send(200, data)
      }
      if (req.method === 'GET' && url.pathname === '/api/user/last-session-summary') {
        const data = await getLastSessionSummary(userId)
        return send(200, data)
      }
      if (req.method === 'PATCH' && url.pathname === '/api/user/settings') {
        const data = await updateUserSettings(userId, body)
        return send(200, data)
      }
      return send(404, { error: 'not found' })
    } catch (error) {
      return send(error.statusCode || 500, { error: error.message || 'error' })
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  t.after(() => server.close())

  const guest = await request(server, '/api/chat/session-end', {
    method: 'POST',
    body: { sessionId: crypto.randomUUID(), conversationId: convo },
  })
  assert.equal(guest.status, 401)

  const cookieA = `hs_session=${jwt.sign({ id: userA }, process.env.JWT_SECRET)}`
  const cookieB = `hs_session=${jwt.sign({ id: userB }, process.env.JWT_SECRET)}`

  const ended = await request(server, '/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { sessionId: crypto.randomUUID(), conversationId: convo },
  })
  assert.equal(ended.status, 200)
  assert.equal(ended.json()?.ok, true)

  const summary = await request(server, '/api/user/last-session-summary', {
    headers: { Cookie: cookieA },
  })
  assert.equal(summary.json()?.hasSummary, true)

  const cross = await request(server, '/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookieB },
    body: { sessionId: crypto.randomUUID(), conversationId: convo },
  })
  assert.equal(cross.json()?.skipped, 'not_found')

  await request(server, '/api/user/last-session-summary', {
    method: 'DELETE',
    headers: { Cookie: cookieA },
  })
  const cleared = await request(server, '/api/user/last-session-summary', {
    headers: { Cookie: cookieA },
  })
  assert.equal(cleared.json()?.summary, null)

  await request(server, '/api/user/settings', {
    method: 'PATCH',
    headers: { Cookie: cookieA },
    body: { memory_enabled: false },
  })
  const off = await request(server, '/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { sessionId: crypto.randomUUID(), conversationId: convo },
  })
  assert.equal(off.json()?.skipped, 'memory_off')
})

const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const jwt = require('jsonwebtoken')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')

loadEnvLocal()

const RUN = process.env.RUN_P1_HTTP === '1'
const BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:3065'
const EMAIL = 'testuser_a@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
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
            headers: res.headers,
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

function parseSse(body) {
  return String(body || '')
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => {
      try {
        return JSON.parse(line.slice(6))
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

test('P1.1 HTTP login, persistence, isolation, and failure paths', { skip: !RUN }, async () => {
  const invalid = await request('/api/auth/login', {
    method: 'POST',
    body: { email: EMAIL, password: 'not-the-password' },
  })
  assert.equal(invalid.status, 401)

  const loginA = await request('/api/auth/login', {
    method: 'POST',
    body: { email: EMAIL, password: PASSWORD },
  })
  assert.equal(loginA.status, 200, String(loginA.body).slice(0, 300))
  const cookieA = cookieHeader(loginA.cookies)
  assert.match(cookieA, /hs_session=/)

  const loginB = await request('/api/auth/login', {
    method: 'POST',
    body: { email: EMAIL_B, password: PASSWORD },
  })
  assert.equal(loginB.status, 200)
  const cookieB = cookieHeader(loginB.cookies)

  const me = await request('/api/auth/me', { headers: { Cookie: cookieA } })
  assert.equal(me.status, 200)
  assert.equal(String(me.json()?.user?.email || me.json()?.email || '').toLowerCase(), EMAIL)

  const expired = jwt.sign(
    { id: '00000000-0000-4000-8000-000000000000', email: EMAIL },
    process.env.JWT_SECRET,
    { expiresIn: -30 },
  )
  const expiredRes = await request('/api/conversations', {
    headers: { Cookie: `hs_session=${expired}` },
  })
  assert.equal(expiredRes.status, 401)

  const anon = await request('/api/conversations')
  assert.equal(anon.status, 401)

  const created = await request('/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { modeId: 'cross' },
  })
  assert.equal(created.status, 201, String(created.body).slice(0, 400))
  const chatA = created.json().conversation
  assert.ok(chatA?.id)

  const createdB = await request('/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookieB },
    body: { modeId: 'vent' },
  })
  const chatB = createdB.json().conversation

  const listed = await request('/api/conversations', { headers: { Cookie: cookieA } })
  assert.equal(listed.status, 200)
  assert.equal(listed.json().conversations.some((row) => row.id === chatB.id), false)

  const send1 = await request(`/api/conversations/${chatA.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { text: 'first authenticated turn', modeId: 'cross', idempotencyKey: 'p1-1', testStub: 'ok' },
  })
  assert.equal(send1.status, 200, send1.body.slice(0, 300))
  assert.ok(parseSse(send1.body).some((row) => row.done === true || row.delta))

  const send2 = await request(`/api/conversations/${chatA.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { text: 'second authenticated turn', modeId: 'cross', idempotencyKey: 'p1-2', testStub: 'ok' },
  })
  assert.equal(send2.status, 200)

  const replay = await request(`/api/conversations/${chatA.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { text: 'first authenticated turn', modeId: 'cross', idempotencyKey: 'p1-1', testStub: 'ok' },
  })
  const replayJson = replay.json()
  if (replayJson) {
    assert.equal(replayJson.replay, true)
  }

  const thread = await request(`/api/conversations/${chatA.id}`, { headers: { Cookie: cookieA } })
  assert.equal(thread.status, 200)
  const messages = thread.json().messages || []
  assert.ok(messages.length >= 4)
  assert.equal(messages[0].text, 'first authenticated turn')
  assert.equal(messages[1].role, 'assistant')

  const cross = await request(`/api/conversations/${chatA.id}`, { headers: { Cookie: cookieB } })
  assert.equal(cross.status, 404)

  const crossSend = await request(`/api/conversations/${chatA.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieB },
    body: { text: 'should not work', modeId: 'cross', idempotencyKey: 'p1-x', testStub: 'ok' },
  })
  assert.ok([403, 404].includes(crossSend.status))

  const providerFail = await request(`/api/conversations/${chatB.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieB },
    body: { text: 'this should fail', modeId: 'vent', idempotencyKey: 'p1-fail', testStub: 'fail' },
  })
  const failEvents = parseSse(providerFail.body)
  assert.ok(
    failEvents.some((row) => row.error) || providerFail.status >= 500,
    'provider failure should surface',
  )
  const failedThread = await request(`/api/conversations/${chatB.id}`, { headers: { Cookie: cookieB } })
  assert.equal(failedThread.status, 200)
  const failedMessages = failedThread.json().messages || []
  assert.equal(failedMessages.filter((row) => row.role === 'assistant').length, 0)
  assert.equal(failedMessages.filter((row) => row.role === 'user').length, 1)

  const retry = await request(`/api/conversations/${chatB.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieB },
    body: { text: 'this should fail', modeId: 'vent', idempotencyKey: 'p1-fail-retry', testStub: 'ok' },
  })
  assert.equal(retry.status, 200)
  const retried = await request(`/api/conversations/${chatB.id}`, { headers: { Cookie: cookieB } })
  const retriedMessages = retried.json().messages || []
  assert.equal(retriedMessages.filter((row) => row.role === 'user').length, 2)
  assert.equal(retriedMessages.filter((row) => row.role === 'assistant').length, 1)
  assert.ok(!retriedMessages.some((row) => /FALLBACK|provider_down|STREAM_FALLBACK/i.test(row.text || '')))

  const beforeReplayCount = messages.length
  const replayAgain = await request(`/api/conversations/${chatA.id}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { text: 'first authenticated turn', modeId: 'cross', idempotencyKey: 'p1-1', testStub: 'ok' },
  })
  assert.equal(replayAgain.status, 200)
  assert.equal(replayAgain.json()?.replay, true)
  const afterReplay = await request(`/api/conversations/${chatA.id}`, { headers: { Cookie: cookieA } })
  assert.equal((afterReplay.json().messages || []).length, beforeReplayCount)

  const deleted = await request(`/api/conversations/${chatA.id}`, {
    method: 'PATCH',
    headers: { Cookie: cookieA },
    body: { status: 'deleted' },
  })
  assert.equal(deleted.status, 200, String(deleted.body).slice(0, 200))
  const listedAfter = await request('/api/conversations', { headers: { Cookie: cookieA } })
  assert.equal(listedAfter.json().conversations.some((row) => row.id === chatA.id), false)
  const reopen = await request(`/api/conversations/${chatA.id}`, { headers: { Cookie: cookieA } })
  assert.equal(reopen.status, 404)
})

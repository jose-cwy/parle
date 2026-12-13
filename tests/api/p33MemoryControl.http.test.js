const test = require('node:test')
const assert = require('node:assert/strict')
const crypto = require('crypto')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { request, cookieHeader, uniqueIp } = require('../../lib/parle/eval/nodeHttp')

loadEnvLocal()

const RUN = process.env.RUN_P33_HTTP === '1'
const BASE = process.env.TEST_API_BASE || 'http://127.0.0.1:3069'
const EMAIL_A = 'testuser_a@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
const PASSWORD = 'TestPassword123!'

function api(path, opts = {}) {
  return request(BASE, path, opts)
}

test('P3.3 HTTP summary isolation, clear, memory-off, guest 401', { skip: !RUN }, async () => {
  const guest = await api('/api/user/last-session-summary')
  assert.equal(guest.status, 401)

  const loginA = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp() },
    body: { email: EMAIL_A, password: PASSWORD },
  })
  assert.equal(loginA.status, 200, String(loginA.body).slice(0, 200))
  const cookieA = cookieHeader(loginA.cookies)

  const loginB = await api('/api/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp() },
    body: { email: EMAIL_B, password: PASSWORD },
  })
  assert.equal(loginB.status, 200)
  const cookieB = cookieHeader(loginB.cookies)

  await api('/api/user/settings', {
    method: 'PATCH',
    headers: { Cookie: cookieA },
    body: { memory_enabled: true, personalisation_enabled: true },
  })

  const created = await api('/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { modeId: 'cross' },
  })
  const conversationId = created.json().conversation.id
  await api(`/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: {
      text: 'I keep thinking about Kendra on the rooftop',
      modeId: 'cross',
      idempotencyKey: `p33-${Date.now()}`,
      testStub: 'ok',
    },
  })
  const ended = await api('/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { sessionId: crypto.randomUUID(), conversationId },
  })
  assert.equal(ended.status, 200)

  const summaryA = await api('/api/user/last-session-summary', { headers: { Cookie: cookieA } })
  assert.equal(summaryA.status, 200)
  assert.equal(summaryA.json()?.hasSummary, true)
  assert.match(String(summaryA.json()?.summary || ''), /Kendra/)

  const summaryB = await api('/api/user/last-session-summary', { headers: { Cookie: cookieB } })
  assert.equal(summaryB.status, 200)
  assert.equal(Boolean(summaryB.json()?.summary && /Kendra/.test(summaryB.json().summary)), false)

  const cleared = await api('/api/user/last-session-summary', {
    method: 'DELETE',
    headers: { Cookie: cookieA },
  })
  assert.equal(cleared.status, 200)
  assert.equal(cleared.json()?.summary, null)

  const after = await api('/api/user/last-session-summary', { headers: { Cookie: cookieA } })
  assert.equal(after.json()?.summary, null)

  const crossClear = await api('/api/user/last-session-summary', {
    method: 'DELETE',
    headers: { Cookie: cookieB },
  })
  assert.equal(crossClear.status, 200)

  await api('/api/user/settings', {
    method: 'PATCH',
    headers: { Cookie: cookieA },
    body: { memory_enabled: false },
  })
  const offEnd = await api('/api/chat/session-end', {
    method: 'POST',
    headers: { Cookie: cookieA },
    body: { sessionId: crypto.randomUUID(), conversationId },
  })
  assert.equal(offEnd.json()?.skipped, 'memory_off')
})

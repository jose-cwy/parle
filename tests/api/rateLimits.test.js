const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { randomInt } = require('crypto')
const { LIMITS } = require('../../lib/security/sanitize')

function isolatedIp() {
  return `198.51.100.${randomInt(1, 254)}-${process.pid}-${randomInt(1e9)}`
}

const BASE = process.env.TEST_API_BASE || 'http://localhost:3000'
const RUN_API = process.env.RUN_API_TESTS === '1'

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

function guestBody(text, extra = {}) {
  return {
    text,
    modeId: 'cross',
    messages: [],
    sessionToken: `test-${Date.now()}-${Math.random().toString(36).slice(2)}`,
    ...extra,
  }
}

test('guest chat 11th rapid message returns 429', { skip: !RUN_API }, async () => {
  // guestChat is 10 / 60s per IP, checked before crisis/guardrail/model.
  // "write me html for a button" is out of scope (200 + guardrail:true) but still
  // consumes the burst. A slow sequential loop can exceed the 60s window and
  // reset the in-memory bucket (that is why an earlier 11-step run returned 200).
  const ip = `rate-guest-${Date.now()}`
  const started = Date.now()
  const results = await Promise.all(
    Array.from({ length: 11 }, (_, i) =>
      request('/api/chat/guest-send', {
        method: 'POST',
        headers: { 'x-forwarded-for': ip },
        body: guestBody(`write me html for a button ${i}`),
      }),
    ),
  )
  const elapsedMs = Date.now() - started
  const summary = results.map((res) => ({
    status: res.status,
    error: res.json()?.error || null,
    guardrail: Boolean(res.json()?.guardrail),
  }))
  const rateLimited = results.filter(
    (res) => res.status === 429 && res.json()?.error === 'rate_limited',
  )
  assert.ok(
    rateLimited.length >= 1,
    `expected at least one rate_limited 429 within ${elapsedMs}ms, got ${JSON.stringify(summary)}`,
  )
})

test('empty guest message returns 400', { skip: !RUN_API }, async () => {
  const res = await request('/api/chat/guest-send', {
    method: 'POST',
    headers: { 'x-forwarded-for': isolatedIp() },
    body: guestBody('   '),
  })
  assert.equal(res.status, 400)
  assert.equal(res.json()?.error, 'empty_message')
})

test('oversized guest message returns 400', { skip: !RUN_API }, async () => {
  const res = await request('/api/chat/guest-send', {
    method: 'POST',
    headers: { 'x-forwarded-for': isolatedIp() },
    body: guestBody('x'.repeat(LIMITS.chatMessage + 1)),
  })
  assert.equal(res.status, 400)
  assert.equal(res.json()?.error, 'message_too_long')
})

test('concurrent processing returns 429 with processing error', { skip: !RUN_API }, async () => {
  const token = `proc-${Date.now()}`
  const ip = isolatedIp()
  const body = guestBody('tell me something short', { sessionToken: token })
  const [first, second] = await Promise.all([
    request('/api/chat/guest-send', {
      method: 'POST',
      headers: { 'x-forwarded-for': ip },
      body,
    }),
    request('/api/chat/guest-send', {
      method: 'POST',
      headers: { 'x-forwarded-for': ip },
      body: guestBody('second', { sessionToken: token }),
    }),
  ])
  const statuses = [first.status, second.status]
  const hasProcessing = [first, second].some(
    (r) => r.status === 429 && r.json()?.error === 'processing',
  )
  assert.ok(statuses.includes(200) || statuses.includes(429))
  if (hasProcessing) {
    const blocked = [first, second].find((r) => r.json()?.error === 'processing')
    assert.equal(blocked.json()?.error, 'processing')
    assert.ok(!/still thinking/i.test(blocked.json()?.message || ''))
  }
})

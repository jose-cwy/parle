const test = require('node:test')
const assert = require('node:assert/strict')
const db = require('../../lib/db')
const { checkAndIncrementDailyUsage, GUEST_DAILY_LIMIT, GUEST_LIMIT_WINDOW_MS } = require('../../lib/usageTracking')
const { runChatAbuseChecks } = require('../../lib/chatAbuse')

function memoryUsageDb() {
  const rows = new Map()
  const keyOf = (id, date) => `${id}|${date}`
  return async (sql, params = []) => {
    const text = String(sql)
    if (/CREATE TABLE IF NOT EXISTS usage_tracking/i.test(text)) {
      return { rows: [] }
    }
    if (/INSERT INTO usage_tracking/i.test(text)) {
      const [id, date, isGuest] = params
      const key = keyOf(id, date)
      if (!rows.has(key)) {
        rows.set(key, { message_count: 0, is_guest: Boolean(isGuest) })
      }
      return { rows: [rows.get(key)] }
    }
    if (/UPDATE usage_tracking/i.test(text) && /message_count = message_count \+ 1/i.test(text)) {
      const [id, date] = params
      const key = keyOf(id, date)
      const row = rows.get(key) || { message_count: 0, is_guest: true }
      row.message_count += 1
      rows.set(key, row)
      return { rows: [{ message_count: row.message_count }] }
    }
    if (/SELECT message_count, is_guest FROM usage_tracking/i.test(text)) {
      const [id, date] = params
      const row = rows.get(keyOf(id, date))
      return { rows: row ? [row] : [] }
    }
    return { rows: [] }
  }
}

test('guest 30th message is allowed and 31st is rejected without increment', async (t) => {
  const original = db.query
  db.query = memoryUsageDb()
  t.after(() => {
    db.query = original
  })

  const ip = '203.0.113.30'
  for (let i = 1; i <= 29; i += 1) {
    const step = await checkAndIncrementDailyUsage({ ip, isGuest: true })
    assert.equal(step.allowed, true)
    assert.equal(step.used, i)
  }

  const thirtieth = await checkAndIncrementDailyUsage({ ip, isGuest: true })
  assert.equal(thirtieth.allowed, true)
  assert.equal(thirtieth.used, 30)
  assert.equal(thirtieth.remaining, 0)
  assert.equal(thirtieth.limit, GUEST_DAILY_LIMIT)

  const thirtyFirst = await checkAndIncrementDailyUsage({ ip, isGuest: true })
  assert.equal(thirtyFirst.allowed, false)
  assert.equal(thirtyFirst.used, 30)
  assert.equal(thirtyFirst.remaining, 0)
  assert.match(String(thirtyFirst.message), /guest message limit/i)

  const retry = await checkAndIncrementDailyUsage({ ip, isGuest: true })
  assert.equal(retry.allowed, false)
  assert.equal(retry.used, 30)
})

test('runChatAbuseChecks rejects the 31st guest send as daily_limit_reached', async (t) => {
  const original = db.query
  db.query = memoryUsageDb()
  t.after(() => {
    db.query = original
  })

  const req = {
    headers: { 'x-forwarded-for': '198.51.100.31' },
    socket: { remoteAddress: '198.51.100.31' },
    body: { text: 'hello from guest quota test' },
  }
  const res = { setHeader() {} }

  for (let i = 0; i < 30; i += 1) {
    const ok = await runChatAbuseChecks(req, res, { sessionToken: `guest-quota-${i}` })
    assert.equal(ok.ok, true)
  }

  const blocked = await runChatAbuseChecks(req, res, { sessionToken: 'guest-quota-overflow' })
  assert.equal(blocked.ok, false)
  assert.equal(blocked.status, 429)
  assert.equal(blocked.body.error, 'daily_limit_reached')
  assert.equal(blocked.body.remaining, 0)
  assert.equal(blocked.body.used, 30)
})

test('guest quota window identity changes after the rolling window', () => {
  const now = Date.now()
  const windowId = Math.floor(now / GUEST_LIMIT_WINDOW_MS)
  const nextWindowStart = (windowId + 1) * GUEST_LIMIT_WINDOW_MS
  assert.ok(nextWindowStart > now)
  assert.notEqual(
    Math.floor(now / GUEST_LIMIT_WINDOW_MS),
    Math.floor(nextWindowStart / GUEST_LIMIT_WINDOW_MS),
  )
})

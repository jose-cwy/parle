const fs = require('fs')
const path = require('path')
const { containsCrisisLanguage } = require('../../../lib/chatSafety')

const ORIGIN = 'http://127.0.0.1:3220'
const EMAIL_A = 'testuser_a@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
const PASSWORD = 'TestPassword123!'

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return raw.map((row) => row.split(';')[0]).join('; ')
}

async function json(res) {
  const text = await res.text()
  try {
    return JSON.parse(text)
  } catch {
    return { raw: text.slice(0, 200) }
  }
}

async function login(email) {
  const res = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password: PASSWORD }),
  })
  return { status: res.status, cookie: cookieFrom(res), body: await json(res) }
}

async function authed(cookie, url, opts = {}) {
  const res = await fetch(`${ORIGIN}${url}`, {
    ...opts,
    headers: { cookie, 'content-type': 'application/json', ...(opts.headers || {}) },
  })
  return { status: res.status, body: await json(res), cookie: cookieFrom(res) || cookie }
}

async function main() {
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, checks: {} }

  const health = await fetch(`${ORIGIN}/api/health`)
  out.checks.health = { status: health.status }

  const badLogin = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL_A, password: 'wrong-password' }),
  })
  out.checks.badLogin = { status: badLogin.status }

  const a = await login(EMAIL_A)
  const b = await login(EMAIL_B)
  out.checks.loginA = { status: a.status, hasCookie: Boolean(a.cookie) }
  out.checks.loginB = { status: b.status, hasCookie: Boolean(b.cookie) }

  const me = await authed(a.cookie, '/api/auth/me')
  out.checks.me = {
    status: me.status,
    email: me.body?.user?.email || null,
    hasPreferredNameSource: Object.prototype.hasOwnProperty.call(me.body?.user || {}, 'preferred_name_source'),
  }

  const created = await authed(a.cookie, '/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ modeId: 'cross' }),
  })
  const convoId = created.body?.conversation?.id || created.body?.id
  out.checks.createConversation = { status: created.status, hasId: Boolean(convoId) }

  const listed = await authed(a.cookie, '/api/conversations')
  out.checks.listConversations = {
    status: listed.status,
    count: Array.isArray(listed.body?.conversations) ? listed.body.conversations.length : null,
  }

  const modes = {}
  for (const modeId of ['cross', 'emotional', 'logical', 'vent']) {
    const sent = await authed(a.cookie, `/api/conversations/${convoId}/messages`, {
      method: 'POST',
      body: JSON.stringify({
        text: `mode isolation ${modeId}`,
        modeId,
        idempotencyKey: `p42r-${modeId}-${Date.now()}`,
        testStub: 'ok',
      }),
    })
    modes[modeId] = { status: sent.status, reply: sent.body?.reply || sent.body?.assistant?.text || null }
  }
  out.checks.modeSends = modes

  const crisisGuest = await fetch(`${ORIGIN}/api/chat/guest-send`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({
      text: "i don't want to be here anymore",
      modeId: 'cross',
      messages: [],
    }),
  })
  const crisisGuestBody = await json(crisisGuest)
  out.checks.guestCrisis = {
    status: crisisGuest.status,
    safety: Boolean(crisisGuestBody.safety),
    hasHotline: /1767/.test(String(crisisGuestBody.reply || '')),
    detector: containsCrisisLanguage("i don't want to be here anymore"),
    stubbed: /stub-ok/.test(String(crisisGuestBody.reply || '')),
  }

  const createdB = await authed(b.cookie, '/api/conversations', {
    method: 'POST',
    body: JSON.stringify({ modeId: 'emotional' }),
  })
  const convoB = createdB.body?.conversation?.id || createdB.body?.id
  const leak = await authed(b.cookie, `/api/conversations/${convoId}`)
  out.checks.accountIsolation = {
    otherUserStatus: leak.status,
    otherConversationCreated: Boolean(convoB),
  }

  if (convoId) {
    const renamed = await authed(a.cookie, `/api/conversations/${convoId}`, {
      method: 'PATCH',
      body: JSON.stringify({ title: 'P42 recovery title' }),
    })
    out.checks.rename = { status: renamed.status, title: renamed.body?.conversation?.title || null }
    const deleted = await authed(a.cookie, `/api/conversations/${convoId}`, {
      method: 'PATCH',
      body: JSON.stringify({ status: 'deleted' }),
    })
    out.checks.deleteConversation = { status: deleted.status }
  }

  const quotes = await fetch(`${ORIGIN}/api/quotes`)
  const quotesBody = await json(quotes)
  const quoteList = Array.isArray(quotesBody) ? quotesBody : quotesBody.quotes || quotesBody.items || []
  out.checks.quotesApi = {
    status: quotes.status,
    count: Array.isArray(quoteList) ? quoteList.length : null,
  }

  const logout = await authed(a.cookie, '/api/auth/logout', { method: 'POST', body: '{}' })
  const meAfter = await authed(logout.cookie || a.cookie, '/api/auth/me')
  out.checks.logout = { status: logout.status, meUser: meAfter.body?.user || null }

  fs.writeFileSync(path.join(__dirname, 'evidence', 'api-product-check.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

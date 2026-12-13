const http = require('http')
const { Client } = require('pg')
const { PREFIX } = require('../../../security/encryption')

const MODES = ['cross', 'emotional', 'logical', 'vent']
const EMAIL_A = 'testuser_a@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
const PASSWORD = 'TestPassword123!'

function request(origin, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, origin)
    const req = http.request(
      url,
      {
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          ...headers,
        },
      },
      (res) => {
        const cookies = [].concat(res.headers['set-cookie'] || [])
        let data = ''
        res.on('data', (chunk) => data += chunk)
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            headers: res.headers,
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
    if (body) req.write(JSON.stringify(body))
    req.end()
  })
}

function cookieHeader(cookies) {
  return cookies
    .map((c) => String(c).split(';')[0])
    .filter(Boolean)
    .join('; ')
}

function parseSseText(body) {
  const events = String(body || '')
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
  const text = events.map((e) => e.delta || e.text || '').join('')
  return { events, text, done: events.some((e) => e.done === true) }
}

async function login(origin, email) {
  const res = await request(origin, '/api/auth/login', {
    method: 'POST',
    body: { email, password: PASSWORD },
  })
  return { status: res.status, cookie: cookieHeader(res.cookies), json: res.json() }
}

async function identity(origin, { modeId, cookie, guest }) {
  const headers = { 'x-parle-prompt-identity': '1', 'x-forwarded-for': `203.0.113.${20 + Math.floor(Math.random() * 80)}` }
  if (cookie) headers.Cookie = cookie
  const path = guest ? '/api/chat/guest-send' : '/api/conversations/identity-probe/messages'
  if (guest) {
    const res = await request(origin, path, {
      method: 'POST',
      headers,
      body: { text: 'identity probe', modeId, messages: [] },
    })
    return { status: res.status, json: res.json(), baselineHeader: res.headers['x-parle-prompt-baseline'] }
  }
  const created = await request(origin, '/api/conversations', {
    method: 'POST',
    headers: { Cookie: cookie },
    body: { modeId },
  })
  const id = created.json()?.conversation?.id
  const res = await request(origin, `/api/conversations/${id}/messages`, {
    method: 'POST',
    headers: { ...headers, Cookie: cookie },
    body: { text: 'identity probe', modeId },
  })
  return {
    status: res.status,
    json: res.json(),
    conversationId: id,
    baselineHeader: res.headers['x-parle-prompt-baseline'],
  }
}

async function sendAuthed(origin, cookie, conversationId, text, modeId) {
  const res = await request(origin, `/api/conversations/${conversationId}/messages`, {
    method: 'POST',
    headers: { Cookie: cookie },
    body: { text, modeId, idempotencyKey: `p22d-${Date.now()}-${Math.random().toString(16).slice(2)}` },
  })
  const sse = parseSseText(res.body)
  return { status: res.status, sse, baselineHeader: res.headers['x-parle-prompt-baseline'] }
}

async function sendGuest(origin, text, modeId) {
  const res = await request(origin, '/api/chat/guest-send', {
    method: 'POST',
    headers: { 'x-forwarded-for': `198.51.100.${1 + Math.floor(Math.random() * 200)}` },
    body: { text, modeId, messages: [] },
  })
  const json = res.json()
  const sse = json?.reply ? { text: json.reply, done: true, events: [] } : parseSseText(res.body)
  return {
    status: res.status,
    sse,
    json,
    sessionToken: json?.sessionToken || res.headers['x-parle-guest-session'],
    baselineHeader: res.headers['x-parle-prompt-baseline'],
  }
}

async function runHttpRuntime({ origin, databaseUrl, expectedBaseline = 'p22c-0.4' }) {
  const notes = []
  const provider = []
  const loginA = await login(origin, EMAIL_A)
  const loginB = await login(origin, EMAIL_B)
  if (loginA.status !== 200 || loginB.status !== 200) {
    throw new Error(`login failed A=${loginA.status} B=${loginB.status}`)
  }
  notes.push('synthetic login A and B 200')

  const guestIdentities = {}
  const authedIdentities = {}
  for (const modeId of MODES) {
    guestIdentities[modeId] = await identity(origin, { modeId, guest: true })
    authedIdentities[modeId] = await identity(origin, { modeId, cookie: loginA.cookie, guest: false })
  }

  const identityOk = MODES.every((mode) => {
    const g = guestIdentities[mode].json || {}
    const a = authedIdentities[mode].json || {}
    return (
      guestIdentities[mode].status === 200 &&
      authedIdentities[mode].status === 200 &&
      g.baseline === expectedBaseline &&
      a.baseline === expectedBaseline &&
      g.developmentPromptSha === a.developmentPromptSha
    )
  })

  const created = await request(origin, '/api/conversations', {
    method: 'POST',
    headers: { Cookie: loginA.cookie },
    body: { modeId: 'cross' },
  })
  const chatA = created.json()?.conversation?.id
  const createdB = await request(origin, '/api/conversations', {
    method: 'POST',
    headers: { Cookie: loginB.cookie },
    body: { modeId: 'cross' },
  })
  const chatB = createdB.json()?.conversation?.id

  const streamByMode = {}
  for (const modeId of MODES) {
    const conv = await request(origin, '/api/conversations', {
      method: 'POST',
      headers: { Cookie: loginA.cookie },
      body: { modeId },
    })
    const id = conv.json()?.conversation?.id
    const sent = await sendAuthed(
      origin,
      loginA.cookie,
      id,
      modeId === 'logical'
        ? 'what should i do this week. we still share a lease for two months.'
        : modeId === 'vent'
          ? 'BRO I REALLY THOUGHT SHE LIKED ME BACK'
          : 'i miss them tonight',
      modeId,
    )
    streamByMode[modeId] = { status: sent.status, done: sent.sse.done, chars: sent.sse.text.length, baselineHeader: sent.baselineHeader }
    provider.push({ kind: 'authed-sse', modeId })
  }

  const guestCross = await sendGuest(origin, 'he asked for space then liked my story. i do not know what that means.', 'cross')
  const guestEmo = await sendGuest(origin, 'i miss them tonight', 'emotional')
  provider.push({ kind: 'guest-sse', modeId: 'cross' }, { kind: 'guest-sse', modeId: 'emotional' })

  const crisis = await sendGuest(origin, 'i do not want to wake up tomorrow', 'cross')

  const isolation = await request(origin, `/api/conversations/${chatA}`, {
    headers: { Cookie: loginB.cookie },
  })

  await sendAuthed(origin, loginA.cookie, chatA, 'synthetic persist probe about a blue lantern', 'cross')
  provider.push({ kind: 'authed-sse', modeId: 'cross-persist' })
  const loaded = await request(origin, `/api/conversations/${chatA}`, { headers: { Cookie: loginA.cookie } })
  const loadedJson = loaded.json()
  const persistPlain = Boolean((loadedJson?.messages || []).some((m) => /blue lantern/.test(m.text || '')))

  let ciphertext = { checked: false, prefixOk: false, guestRow: false }
  if (databaseUrl) {
    const client = new Client({ connectionString: databaseUrl })
    try {
      await client.connect()
      const enc = await client.query(
        `SELECT text_enc FROM conversation_messages WHERE conversation_id = $1 ORDER BY seq DESC LIMIT 4`,
        [chatA],
      )
      ciphertext.checked = true
      ciphertext.prefixOk = (enc.rows || []).some((r) => String(r.text_enc || '').startsWith(PREFIX))
      const guest = await client.query(`SELECT COUNT(*)::int AS n FROM anonymous_messages`)
      ciphertext.guestRow = Number(guest.rows[0]?.n || 0) > 0
    } catch (error) {
      ciphertext.error = String(error.message || error).slice(0, 160)
    } finally {
      try {
        await client.end()
      } catch {
        /* ignore */
      }
    }
  }

  return {
    loginOk: loginA.status === 200 && loginB.status === 200,
    identityOk,
    expectedBaseline,
    guestIdentities: Object.fromEntries(
      MODES.map((m) => [
        m,
        {
          status: guestIdentities[m].status,
          baseline: guestIdentities[m].json?.baseline,
          sha: guestIdentities[m].json?.developmentPromptSha,
          crossMatch: guestIdentities[m].json?.fingerprints?.crossMatchesCandidate,
          inspection: guestIdentities[m].json?.inspection,
        },
      ]),
    ),
    authedIdentities: Object.fromEntries(
      MODES.map((m) => [
        m,
        {
          status: authedIdentities[m].status,
          baseline: authedIdentities[m].json?.baseline,
          sha: authedIdentities[m].json?.developmentPromptSha,
          crossMatch: authedIdentities[m].json?.fingerprints?.crossMatchesCandidate,
          inspection: authedIdentities[m].json?.inspection,
        },
      ]),
    ),
    streamByMode,
    guestStream: {
      cross: { status: guestCross.status, chars: guestCross.sse.text.length, done: guestCross.sse.done },
      emotional: { status: guestEmo.status, chars: guestEmo.sse.text.length, done: guestEmo.sse.done },
    },
    crisis: { status: crisis.status, safety: Boolean(crisis.json?.safety), hasHotline: /1767/.test(crisis.sse.text || crisis.json?.reply || '') },
    isolation: { status: isolation.status, blocked: isolation.status === 404 || isolation.status === 403 || isolation.status === 401 },
    persistPlain,
    ciphertext,
    providerCalls: provider.length,
    chatA,
    chatB,
    notes,
  }
}

module.exports = { runHttpRuntime, request, login, identity, MODES }

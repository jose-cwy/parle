const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

const ORIGIN = 'http://127.0.0.1:3220'
const EMAIL = 'testuser_a@parle.test'
const PASSWORD = 'TestPassword123!'

function cookieFrom(res) {
  const raw = res.headers.getSetCookie ? res.headers.getSetCookie() : []
  return raw.map((row) => row.split(';')[0]).join('; ')
}

async function main() {
  const login = await fetch(`${ORIGIN}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: EMAIL, password: PASSWORD }),
  })
  const cookie = cookieFrom(login)
  const created = await fetch(`${ORIGIN}/api/conversations`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ modeId: 'logical' }),
  })
  const createdBody = await created.json()
  const id = createdBody.conversation.id
  const send = await fetch(`${ORIGIN}/api/conversations/${id}/messages`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json', accept: 'text/event-stream' },
    body: JSON.stringify({
      text: 'logical mode persistence check',
      modeId: 'logical',
      idempotencyKey: `p42r-logical-${Date.now()}`,
      testStub: 'ok',
    }),
  })
  const sendText = await send.text()
  const detail = await fetch(`${ORIGIN}/api/conversations/${id}`, { headers: { cookie } })
  const detailBody = await detail.json()
  const quotes = await fetch(`${ORIGIN}/api/quotes`, { headers: { cookie } })
  const quotesBody = await quotes.json()
  const quoteList = Array.isArray(quotesBody) ? quotesBody : quotesBody.quotes || []

  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p42-recovery-encrypt' })
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const rows = await client.query(
    'SELECT role, left(text_enc, 7) AS prefix FROM conversation_messages WHERE conversation_id = $1 ORDER BY seq',
    [id],
  )
  const mode = await client.query('SELECT mode_id FROM conversations WHERE id = $1', [id])
  await client.end()

  const crisisAuth = await fetch(`${ORIGIN}/api/conversations/${id}/messages`, {
    method: 'POST',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({
      text: "i don't want to be here anymore",
      modeId: 'logical',
      idempotencyKey: `p42r-crisis-${Date.now()}`,
    }),
  })
  const crisisBody = await crisisAuth.json().catch(() => ({}))

  await fetch(`${ORIGIN}/api/conversations/${id}`, {
    method: 'PATCH',
    headers: { cookie, 'content-type': 'application/json' },
    body: JSON.stringify({ status: 'deleted' }),
  })

  const out = {
    generatedAt: new Date().toISOString(),
    sendStatus: send.status,
    sendLooksLikeSse: /data:/.test(sendText),
    sendHasStub: /stub-ok/.test(sendText),
    detailStatus: detail.status,
    messageCount: Array.isArray(detailBody.messages) ? detailBody.messages.length : null,
    assistantHasStub: (detailBody.messages || []).some((row) => row.role === 'assistant' && /stub-ok/.test(row.text || '')),
    storedMode: mode.rows[0]?.mode_id || detailBody.conversation?.mode_id || null,
    encryptedPrefixes: rows.rows.map((row) => ({ role: row.role, prefix: row.prefix })),
    quotesStatus: quotes.status,
    quotesCount: Array.isArray(quoteList) ? quoteList.length : (quotesBody && typeof quotesBody === 'object' ? Object.keys(quotesBody).length : null),
    authedCrisisStatus: crisisAuth.status,
    authedCrisisSafety: Boolean(crisisBody.safety),
    authedCrisisHotline: /1767/.test(String(crisisBody.reply || '')),
    authedCrisisStubbed: /stub-ok/.test(String(crisisBody.reply || '')),
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'api-followup-check.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

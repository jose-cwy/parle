#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { decrypt } = require('../../../lib/security/encryption')
const { loadLastGuestMessages } = (() => {
  try {
    return require('../../../lib/parle/crisisPersist')
  } catch {
    return {}
  }
})()

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const sessions = await client.query(
    `SELECT session_token, COUNT(*)::int AS n
     FROM anonymous_messages
     WHERE session_token LIKE 'p44c-guest-%'
     GROUP BY session_token
     ORDER BY MAX(created_at) DESC
     LIMIT 3`,
  )
  const token = sessions.rows[0]?.session_token
  const rows = await client.query(
    `SELECT id, role, reply_kind, created_at, ctid, content
     FROM anonymous_messages
     WHERE session_token = $1
     ORDER BY created_at ASC, ctid ASC`,
    [token],
  )
  const decoded = rows.rows.map((row) => ({
    role: row.role,
    reply_kind: row.reply_kind,
    created_at: row.created_at,
    ctid: row.ctid,
    text: String(decrypt(row.content) || '').slice(0, 80),
  }))
  const byId = await client.query(
    `SELECT role, created_at, id
     FROM anonymous_messages
     WHERE session_token = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 2`,
    [token],
  )
  console.log(JSON.stringify({
    token,
    count: decoded.length,
    decoded,
    lastTwoById: byId.rows,
    helperExport: typeof loadLastGuestMessages,
  }, null, 2))
  await client.end()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

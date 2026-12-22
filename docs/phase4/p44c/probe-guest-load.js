#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  process.env.DATABASE_URL = runtime.databaseUrl
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  process.env.DATABASE_SSL = 'false'
  const { decrypt } = require('../../../lib/security/encryption')
  const db = require('../../../lib/db')
  const tokenRow = await db.query(
    `SELECT session_token FROM anonymous_messages
     WHERE session_token LIKE 'p44c-probe-persist-%'
     ORDER BY created_at DESC LIMIT 1`,
  )
  const token = tokenRow.rows[0]?.session_token
  const result = await db.query(
    `SELECT role, content
     FROM anonymous_messages
     WHERE session_token = $1
     ORDER BY created_at DESC, id DESC
     LIMIT 2`,
    [token],
  )
  const mapped = (result.rows || []).map((row) => ({
    role: row.role,
    rawPrefix: String(row.content || '').slice(0, 12),
    text: decrypt(row.content),
  }))
  console.log(JSON.stringify({ token, mapped }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

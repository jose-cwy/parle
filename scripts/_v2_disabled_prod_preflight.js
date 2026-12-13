#!/usr/bin/env node
/** Read-only production identity and aggregate counts. Never prints URLs, secrets, or row text. */
const crypto = require('crypto')
const { Client } = require('pg')
const { loadEnvLocal, publicHost, PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('./rehearsalEnv')
const { PREFIX } = require('../lib/security/encryption')

loadEnvLocal()

function fingerprint(value) {
  const raw = String(value || '')
  if (!raw) return { present: false, sha25612: null, byteLength: 0 }
  return {
    present: true,
    sha25612: crypto.createHash('sha256').update(raw).digest('hex').slice(0, 12),
    byteLength: Buffer.byteLength(raw),
  }
}

async function main() {
  const url = String(process.env.DATABASE_URL || '').trim()
  if (!url) throw new Error('DATABASE_URL missing')
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: true } })
  await client.connect()
  try {
    const ident = await client.query(`
      SELECT current_database() AS db,
             current_setting('neon.project_id', true) AS project_id,
             current_setting('neon.branch_id', true) AS branch_id
    `)
    const row = ident.rows[0]
    if (row.project_id !== EXPECTED_PROJECT_ID || row.branch_id !== PRIMARY_BRANCH_ID) {
      throw new Error(`not primary ${row.project_id}/${row.branch_id}`)
    }
    const ledger = await client.query(
      `SELECT version, status FROM schema_migrations WHERE status = 'applied' ORDER BY version`,
    )
    const rollout = await client.query(
      `SELECT key, enabled, epoch FROM parle_v2_rollout ORDER BY key`,
    )
    const barrier = await client.query(
      `SELECT frozen, epoch, reason FROM parle_legacy_write_barrier WHERE key = 'chat_memory'`,
    )
    const trigger = await client.query(
      `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_chat_memory_legacy_write_barrier'`,
    )
    const counts = await client.query(`
      SELECT
        (SELECT COUNT(*)::bigint FROM chat_memory) AS chat_memory,
        (SELECT COUNT(*)::bigint FROM chat_memory WHERE text LIKE 'enc:v1:%') AS chat_memory_enc_v1,
        (SELECT COUNT(*)::bigint FROM conversations) AS conversations,
        (SELECT COUNT(*)::bigint FROM conversation_messages) AS conversation_messages,
        (SELECT COUNT(*)::bigint FROM conversation_requests) AS conversation_requests,
        (SELECT COUNT(*)::bigint FROM user_chat_migration) AS user_chat_migration,
        (SELECT COUNT(*)::bigint FROM user_chat_migration WHERE state IN ('migrating', 'interrupted', 'pending_quiesce')) AS wrap_in_progress,
        (SELECT COUNT(*)::bigint FROM conversation_legacy_map) AS conversation_legacy_map,
        (SELECT COUNT(*)::bigint FROM conversation_messages WHERE text_enc LIKE 'enc:v1:%') AS v2_text_enc_v1
    `)
    const localKey = fingerprint(process.env.DATA_ENCRYPTION_KEY)
    console.log(JSON.stringify({
      host: publicHost(url),
      db: row.db,
      project_id: row.project_id,
      branch_id: row.branch_id,
      ledger: ledger.rows.map((item) => `${item.version}:${item.status}`),
      rollout: rollout.rows,
      barrier: barrier.rows[0] || null,
      triggerEnabled: trigger.rows[0]?.tgenabled || null,
      counts: counts.rows[0],
      localEncryptionKey: { present: localKey.present, sha25612: localKey.sha25612, prefix: PREFIX },
      envFlags: {
        PARLE_V2_WRITES: process.env.PARLE_V2_WRITES || '',
        NEXT_PUBLIC_PARLE_V2_SURFACE: process.env.NEXT_PUBLIC_PARLE_V2_SURFACE || '',
        PRIMARY_CUTOVER_EXECUTE_ENABLED: process.env.PRIMARY_CUTOVER_EXECUTE_ENABLED || '',
      },
    }, null, 2))
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

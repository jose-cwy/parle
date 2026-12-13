#!/usr/bin/env node
/** Read-only aggregate fingerprint. Never prints URLs, secrets, emails, or ciphertext. */
const { Client } = require('pg')
const { loadEnvLocal, publicHost, PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('./rehearsalEnv')

loadEnvLocal()

const PINNED_0013 = 'bfaa4993e60c2ce1756fda3462ac815fc4766d36fb07cfc879baa532bed43f68'
const EXPECTED_LEDGER = [
  '0003_phase3_analytics.sql',
  '0004_auth_identities.sql',
  '0005_conversations_v2.sql',
  '0006_conversation_lease_token.sql',
  '0007_legacy_wrap_migration.sql',
  '0008_legacy_wrap_origin_triggers.sql',
  '0009_timeline_revision.sql',
  '0010_parle_ops_controls.sql',
  '0011_legacy_write_barrier.sql',
  '0012_chat_memory_write_guard.sql',
  '0013_parle_v2_rollout.sql',
]

async function fingerprint(client, url) {
  const ident = await client.query(`
    SELECT current_database() AS database,
           current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id,
           clock_timestamp() AS snapshot_at
  `)
  const cols = await client.query(`
    SELECT column_name
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = 'chat_memory'
    ORDER BY ordinal_position
  `)
  const names = cols.rows.map((row) => row.column_name)
  const hasTraining = names.includes('training_content')
  const ledger = await client.query(
    `SELECT version, checksum, status FROM schema_migrations ORDER BY version`,
  )
  const rollout = await client.query(
    `SELECT key, enabled, epoch FROM parle_v2_rollout ORDER BY key`,
  )
  const barrier = await client.query(
    `SELECT COUNT(*)::int AS n, MIN(frozen::int) AS frozen_min, MAX(frozen::int) AS frozen_max,
            MIN(epoch) AS epoch, MIN(reason) AS reason
     FROM parle_legacy_write_barrier WHERE key = 'chat_memory'`,
  )
  const trigger = await client.query(
    `SELECT tgenabled FROM pg_trigger WHERE tgname = 'trg_chat_memory_legacy_write_barrier'`,
  )
  const hist = await client.query(`
    SELECT
      (SELECT COUNT(*)::bigint FROM users) AS users,
      COUNT(*)::bigint AS chat_memory,
      COUNT(DISTINCT user_id)::bigint AS owners,
      COALESCE(MIN(id), 0)::bigint AS min_id,
      COALESCE(MAX(id), 0)::bigint AS max_id,
      COALESCE(SUM(id), 0)::bigint AS sum_id,
      COUNT(*) FILTER (WHERE text LIKE 'enc:v1:%')::bigint AS text_enc_v1,
      COUNT(*) FILTER (WHERE text IS NOT NULL AND text NOT LIKE 'enc:v1:%')::bigint AS text_unexpected,
      COUNT(*) FILTER (WHERE user_id IS NULL)::bigint AS null_owners
      ${hasTraining ? `,
      COUNT(*) FILTER (WHERE training_content LIKE 'enc:v1:%')::bigint AS training_enc_v1,
      COUNT(*) FILTER (WHERE training_content IS NOT NULL AND training_content NOT LIKE 'enc:v1:%')::bigint AS training_unexpected,
      COUNT(*) FILTER (WHERE training_content IS NULL)::bigint AS training_null
      ` : ''}
    FROM chat_memory
  `)
  const v2 = await client.query(`
    SELECT
      (SELECT COUNT(*)::bigint FROM conversations) AS conversations,
      (SELECT COUNT(*)::bigint FROM conversation_messages) AS conversation_messages,
      (SELECT COUNT(*)::bigint FROM conversation_requests) AS conversation_requests,
      (SELECT COUNT(*)::bigint FROM user_chat_migration) AS user_chat_migration,
      (SELECT COUNT(*)::bigint FROM user_chat_migration
        WHERE state IN ('migrating', 'interrupted', 'pending_quiesce')) AS wrap_in_progress,
      (SELECT COUNT(*)::bigint FROM conversation_legacy_map) AS conversation_legacy_map
  `)
  const row = ident.rows[0]
  const b = barrier.rows[0]
  const checksum0013 = ledger.rows.find((item) => item.version === '0013_parle_v2_rollout.sql')
  return {
    host: publicHost(url),
    database: row.database,
    project_id: row.project_id,
    branch_id: row.branch_id,
    snapshot_at: row.snapshot_at,
    chat_memory_columns: names,
    ledger: ledger.rows.map((item) => ({
      version: item.version,
      status: item.status,
      checksum12: String(item.checksum || '').slice(0, 12),
      checksum_match_0013: item.version === '0013_parle_v2_rollout.sql'
        ? item.checksum === PINNED_0013
        : undefined,
    })),
    checksum_0013: checksum0013 ? checksum0013.checksum : null,
    checksum_0013_match: checksum0013 ? checksum0013.checksum === PINNED_0013 : false,
    ledger_versions: ledger.rows.filter((item) => item.status === 'applied').map((item) => item.version),
    pending_or_failed: ledger.rows.filter((item) => item.status !== 'applied').map((item) => item.version),
    expected_ledger_ok: EXPECTED_LEDGER.every((name) => ledger.rows.some((item) => item.version === name && item.status === 'applied')),
    rollout: rollout.rows,
    barrier: {
      rows: b.n,
      frozen: b.frozen_min === 1,
      epoch: b.epoch == null ? null : String(b.epoch),
      reason: b.reason,
    },
    triggerEnabled: trigger.rows[0]?.tgenabled || null,
    history: hist.rows[0],
    v2: v2.rows[0],
  }
}

async function main() {
  const url = String(process.env.DATABASE_URL || '').trim()
  if (!url) throw new Error('DATABASE_URL missing')
  const expectBranch = process.argv.includes('--expect-primary') ? PRIMARY_BRANCH_ID : (process.argv.find((item) => item.startsWith('--expect-branch=')) || '').slice('--expect-branch='.length)
  const client = new Client({ connectionString: url, ssl: { rejectUnauthorized: true } })
  await client.connect()
  try {
    await client.query('BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY')
    const data = await fingerprint(client, url)
    await client.query('COMMIT')
    if (data.project_id !== EXPECTED_PROJECT_ID) throw new Error('unexpected project')
    if (expectBranch && data.branch_id !== expectBranch) throw new Error(`unexpected branch ${data.branch_id}`)
    console.log(JSON.stringify(data, null, 2))
  } catch (error) {
    try { await client.query('ROLLBACK') } catch { /* ignore */ }
    throw error
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

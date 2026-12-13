/**
 * V2 write/UI rollout. Default off. Fail-closed if the control cannot be read.
 * Separate from legacy freeze and from generation read_only (parle_ops_controls).
 */
const db = require('../db')
const {
  PRIMARY_BRANCH_ID,
  CURRENT_REHEARSAL_BRANCH,
  EXPECTED_PROJECT_ID,
  SYNTHETIC_LOCAL_BRANCH_ID,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  syntheticLocalEnabled,
  isLoopbackDatabaseUrl,
} = require('../../scripts/rehearsalEnv')

const REHEARSAL_BRANCH_ID = CURRENT_REHEARSAL_BRANCH
const WRITE_DISABLED = 'v2_writes_disabled'
const ROLLOUT_WRITES = 'writes'
const ROLLOUT_UI = 'ui'

function isV2WriteFlagOn(env = process.env) {
  return String(env.PARLE_V2_WRITES || '') === '1'
}

function isV2SurfaceEnabled(env = process.env) {
  return String(env.NEXT_PUBLIC_PARLE_V2_SURFACE || '') === '1'
}

function v2WritesDisabledError() {
  const error = new Error(WRITE_DISABLED)
  error.statusCode = 403
  error.body = { error: WRITE_DISABLED }
  return error
}

async function resolveIdentity(query) {
  const result = await query(`
    SELECT current_setting('neon.project_id', true) AS project_id,
           current_setting('neon.branch_id', true) AS branch_id
  `)
  return result.rows[0] || {}
}

async function rolloutRelation(query) {
  const result = await query(`SELECT to_regclass('public.parle_v2_rollout') AS name`)
  return result.rows[0]?.name || null
}

async function readEnabled(query, key) {
  const relation = await rolloutRelation(query)
  if (!relation) return null
  const result = await query(
    `SELECT enabled FROM parle_v2_rollout WHERE key = $1`,
    [key],
  )
  if (!result.rows[0]) return null
  return Boolean(result.rows[0].enabled)
}

function approvedHost(identity, env = process.env) {
  if (!identity?.branch_id) return false
  if (identity.project_id && identity.project_id !== EXPECTED_PROJECT_ID) return false
  if (identity.branch_id === PRIMARY_BRANCH_ID || identity.branch_id === REHEARSAL_BRANCH_ID) {
    return true
  }
  return (
    identity.branch_id === SYNTHETIC_LOCAL_BRANCH_ID
    && syntheticLocalEnabled(env)
    && isLoopbackDatabaseUrl(env.DATABASE_URL)
  )
}

function requiresHistoryReadyForUi(identity, env = process.env) {
  return identity.branch_id === PRIMARY_BRANCH_ID
    || (
      identity.branch_id === SYNTHETIC_LOCAL_BRANCH_ID
      && syntheticLocalEnabled(env)
    )
}

async function v2WritesAllowed({
  env = process.env,
  query = (text, params) => db.query(text, params),
} = {}) {
  if (!isV2WriteFlagOn(env)) return false
  try {
    const identity = await resolveIdentity(query)
    if (!approvedHost(identity, env)) return false
    const enabled = await readEnabled(query, ROLLOUT_WRITES)
    return enabled === true
  } catch (error) {
    const unavailable = new Error('database_unavailable')
    unavailable.statusCode = 503
    unavailable.body = { error: 'database_unavailable' }
    unavailable.cause = error
    throw unavailable
  }
}

async function legacyHistoryReadyForUi(query, options = {}) {
  const memory = await query(`SELECT to_regclass('public.chat_memory') AS name`)
  if (!memory.rows[0]?.name) return false
  const migration = await query(`SELECT to_regclass('public.user_chat_migration') AS name`)
  if (!migration.rows[0]?.name) return false
  const ownerIds = Array.isArray(options.ownerIds) && options.ownerIds.length
    ? options.ownerIds
    : null
  const result = await query(`
    WITH owners AS (
      SELECT DISTINCT user_id FROM chat_memory
      WHERE ($1::uuid[] IS NULL OR user_id = ANY($1::uuid[]))
    ),
    wraps AS (
      SELECT user_id, COUNT(*)::int AS n
      FROM conversations
      WHERE origin = 'legacy_timeline'
      GROUP BY user_id
    ),
    unmapped AS (
      SELECT DISTINCT m.user_id
      FROM chat_memory m
      WHERE NOT EXISTS (
        SELECT 1 FROM conversation_legacy_map map
        WHERE map.user_id = m.user_id AND map.chat_memory_id = m.id
      )
    ),
    extras AS (
      SELECT DISTINCT c.user_id
      FROM conversation_messages cm
      JOIN conversations c ON c.id = cm.conversation_id
      WHERE c.origin = 'legacy_timeline'
        AND NOT EXISTS (
          SELECT 1 FROM conversation_legacy_map map
          WHERE map.conversation_message_id = cm.id
        )
    ),
    mismatch AS (
      SELECT DISTINCT m.user_id
      FROM chat_memory m
      JOIN conversation_legacy_map map
        ON map.user_id = m.user_id AND map.chat_memory_id = m.id
      JOIN conversation_messages dest ON dest.id = map.conversation_message_id
      WHERE m.text IS DISTINCT FROM dest.text_enc
         OR m.created_at IS DISTINCT FROM dest.created_at
         OR dest.user_id IS DISTINCT FROM m.user_id
    ),
    src_order AS (
      SELECT
        m.user_id,
        m.id,
        ROW_NUMBER() OVER (PARTITION BY m.user_id ORDER BY m.created_at ASC, m.id ASC) AS rn
      FROM chat_memory m
    ),
    dst_order AS (
      SELECT
        map.user_id,
        map.chat_memory_id,
        ROW_NUMBER() OVER (PARTITION BY map.user_id ORDER BY dest.seq ASC) AS rn
      FROM conversation_legacy_map map
      JOIN conversation_messages dest ON dest.id = map.conversation_message_id
    ),
    order_bad AS (
      SELECT DISTINCT s.user_id
      FROM src_order s
      JOIN dst_order d ON d.user_id = s.user_id AND d.rn = s.rn
      WHERE s.id IS DISTINCT FROM d.chat_memory_id
    )
    SELECT NOT EXISTS (
      SELECT 1
      FROM owners o
      LEFT JOIN user_chat_migration m ON m.user_id = o.user_id
      LEFT JOIN wraps w ON w.user_id = o.user_id
      WHERE m.state IS DISTINCT FROM 'migrated'
         OR COALESCE(w.n, 0) <> 1
         OR EXISTS (SELECT 1 FROM unmapped u WHERE u.user_id = o.user_id)
         OR EXISTS (SELECT 1 FROM extras e WHERE e.user_id = o.user_id)
         OR EXISTS (SELECT 1 FROM mismatch x WHERE x.user_id = o.user_id)
         OR EXISTS (SELECT 1 FROM order_bad b WHERE b.user_id = o.user_id)
    ) AS ready
  `, [ownerIds])
  return result.rows[0]?.ready === true
}

async function v2UiAllowed({
  env = process.env,
  query = (text, params) => db.query(text, params),
} = {}) {
  try {
    const identity = await resolveIdentity(query)
    if (!approvedHost(identity, env)) return false
    const enabled = await readEnabled(query, ROLLOUT_UI)
    if (enabled !== true) return false
    if (requiresHistoryReadyForUi(identity, env)) {
      if (!(await v2WritesAllowed({ env, query }))) return false
      return await legacyHistoryReadyForUi(query)
    }
    return true
  } catch {
    return false
  }
}

async function readV2Rollout({
  env = process.env,
  query = (text, params) => db.query(text, params),
} = {}) {
  const writesFlag = isV2WriteFlagOn(env)
  try {
    const identity = await resolveIdentity(query)
    const writesEnabled = await readEnabled(query, ROLLOUT_WRITES)
    const uiEnabled = await readEnabled(query, ROLLOUT_UI)
    const hostOk = approvedHost(identity, env)
    const writes = hostOk && writesFlag && writesEnabled === true
    const uiBit = hostOk && uiEnabled === true
    let historyReady = true
    if (requiresHistoryReadyForUi(identity, env)) {
      historyReady = await legacyHistoryReadyForUi(query)
    }
    const ui = requiresHistoryReadyForUi(identity, env)
      ? uiBit && writes && historyReady
      : uiBit
    return {
      projectId: identity.project_id || null,
      branchId: identity.branch_id || null,
      writesFlag,
      writesEnabled: writesEnabled === true,
      uiEnabled: uiEnabled === true,
      writes,
      ui,
      historyReady,
      controlPresent: writesEnabled !== null && uiEnabled !== null,
      partial: (uiBit && !writes)
        || (writes && !uiBit)
        || (requiresHistoryReadyForUi(identity, env) && uiBit && !historyReady),
    }
  } catch {
    return {
      projectId: null,
      branchId: null,
      writesFlag,
      writesEnabled: false,
      uiEnabled: false,
      writes: false,
      ui: false,
      historyReady: false,
      controlPresent: false,
      partial: false,
    }
  }
}

async function assertV2WritesAllowed(options) {
  try {
    if (!(await v2WritesAllowed(options))) {
      throw v2WritesDisabledError()
    }
  } catch (error) {
    if (error?.body?.error === WRITE_DISABLED) throw error
    if (error?.statusCode === 503 && error?.body?.error === 'database_unavailable') throw error
    const unavailable = new Error('database_unavailable')
    unavailable.statusCode = 503
    unavailable.body = { error: 'database_unavailable' }
    unavailable.cause = error
    throw unavailable
  }
}

async function setV2Rollout({
  writes,
  ui,
  reason,
  authorizePrimary = false,
  primaryExecuteAuthorized = false,
  connect = () => db.pool.connect(),
} = {}) {
  const authorizePrimaryExecute = primaryExecuteAuthorized === true
  const client = await connect()
  try {
    await client.query('BEGIN')
    const query = (text, params) => client.query(text, params)
    const identity = await resolveIdentity(query)
    if (identity.project_id !== EXPECTED_PROJECT_ID) {
      throw new Error('Refusing V2 rollout change on unexpected project')
    }
    if (identity.branch_id === PRIMARY_BRANCH_ID) {
      if (!authorizePrimary) {
        throw new Error('Refusing V2 rollout changes on the audited primary')
      }
      if (!PRIMARY_CUTOVER_EXECUTE_ENABLED && !authorizePrimaryExecute) {
        throw new Error('Primary V2 rollout mutation is prepared but not executable in this phase')
      }
    }
    const syntheticOk =
      identity.branch_id === SYNTHETIC_LOCAL_BRANCH_ID
      && syntheticLocalEnabled()
      && isLoopbackDatabaseUrl(process.env.DATABASE_URL)
    if (
      identity.branch_id !== PRIMARY_BRANCH_ID
      && identity.branch_id !== REHEARSAL_BRANCH_ID
      && !syntheticOk
    ) {
      throw new Error(`Refusing V2 rollout changes on ${identity.branch_id || 'unknown'}`)
    }
    const activationHost = identity.branch_id === PRIMARY_BRANCH_ID || syntheticOk
    if (activationHost && (ui === true || writes === true)) {
      if (!(await legacyHistoryReadyForUi(query))) {
        throw new Error('Refusing V2 activation before full wrap reconciliation')
      }
    }
    const relation = await rolloutRelation(query)
    if (!relation) {
      throw new Error('parle_v2_rollout is not applied')
    }
    const updates = []
    if (typeof writes === 'boolean') {
      updates.push(
        query(
          `UPDATE parle_v2_rollout
           SET enabled = $2, epoch = epoch + 1, reason = $3, updated_at = now()
           WHERE key = $1
           RETURNING key, enabled, epoch, reason`,
          [ROLLOUT_WRITES, writes, String(reason || '').slice(0, 200) || null],
        ),
      )
    }
    if (typeof ui === 'boolean') {
      updates.push(
        query(
          `UPDATE parle_v2_rollout
           SET enabled = $2, epoch = epoch + 1, reason = $3, updated_at = now()
           WHERE key = $1
           RETURNING key, enabled, epoch, reason`,
          [ROLLOUT_UI, ui, String(reason || '').slice(0, 200) || null],
        ),
      )
    }
    const rows = []
    for (const pending of updates) {
      const result = await pending
      if (!result.rows[0]) throw new Error('rollout row missing')
      rows.push(result.rows[0])
    }
    await client.query('COMMIT')
    return rows
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  } finally {
    client.release()
  }
}

module.exports = {
  WRITE_DISABLED,
  REHEARSAL_BRANCH_ID,
  PRIMARY_BRANCH_ID,
  ROLLOUT_WRITES,
  ROLLOUT_UI,
  isV2WriteFlagOn,
  isV2SurfaceEnabled,
  v2WritesDisabledError,
  v2WritesAllowed,
  v2UiAllowed,
  legacyHistoryReadyForUi,
  readV2Rollout,
  assertV2WritesAllowed,
  setV2Rollout,
}

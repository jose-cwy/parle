const crypto = require('crypto')
const db = require('../db')
const { providerUsageFromChunk } = require('../openai')

const PRIMARY_ENDPOINT_MARKER = 'ep-ancient-firefly-apt9ih8w'
const PRIMARY_BRANCH_ID = 'br-morning-sun-apghun9g'

const GENERATION_STATUSES = new Set(['completed', 'incomplete', 'interrupted', 'error'])
const DELIVERY_STATUSES = new Set(['delivered', 'not_delivered', 'unknown'])
const USAGE_SOURCES = new Set(['provider', 'absent', 'unavailable'])
const ACTOR_KINDS = new Set(['user', 'guest'])

const CREATE_TABLE_SQL = `
CREATE TABLE IF NOT EXISTS generation_usage (
  request_id TEXT PRIMARY KEY,
  actor_kind TEXT NOT NULL CHECK (actor_kind IN ('user', 'guest')),
  user_id UUID REFERENCES users(id) ON DELETE SET NULL,
  guest_ref TEXT,
  conversation_id UUID,
  mode_id TEXT,
  model TEXT,
  prompt_tokens INTEGER,
  completion_tokens INTEGER,
  total_tokens INTEGER,
  cached_input_tokens INTEGER,
  reasoning_tokens INTEGER,
  usage_source TEXT NOT NULL CHECK (usage_source IN ('provider', 'absent', 'unavailable')),
  usage_reported BOOLEAN NOT NULL DEFAULT FALSE,
  generation_status TEXT NOT NULL
    CHECK (generation_status IN ('completed', 'incomplete', 'interrupted', 'error')),
  delivery_status TEXT NOT NULL
    CHECK (delivery_status IN ('delivered', 'not_delivered', 'unknown')),
  provider_success BOOLEAN NOT NULL DEFAULT FALSE,
  endpoint TEXT,
  provider_request_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
)
`

const CREATE_INDEX_SQL = [
  `CREATE INDEX IF NOT EXISTS idx_generation_usage_created
     ON generation_usage (created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_generation_usage_actor_created
     ON generation_usage (actor_kind, created_at DESC)`,
  `CREATE INDEX IF NOT EXISTS idx_generation_usage_user_created
     ON generation_usage (user_id, created_at DESC)
     WHERE user_id IS NOT NULL`,
]

const CREATE_GENERATION_USAGE_SQL = [CREATE_TABLE_SQL, ...CREATE_INDEX_SQL].join(';\n')

function hashOpaqueRef(value) {
  const text = String(value || '').trim()
  if (!text) return null
  return crypto.createHash('sha256').update(text).digest('hex').slice(0, 32)
}

function looksLikePrimaryDatabaseUrl(url) {
  const raw = String(url || '')
  return (
    raw.includes(PRIMARY_ENDPOINT_MARKER)
    || raw.includes(PRIMARY_BRANCH_ID)
  )
}

function writeDecision(env = process.env) {
  const url = String(env.DATABASE_URL || '').trim()
  if (!url) {
    return { allowed: false, reason: 'missing_database_url' }
  }
  if (looksLikePrimaryDatabaseUrl(url) && env.PARLE_GENERATION_USAGE_PRIMARY !== '1') {
    return { allowed: false, reason: 'refused_primary' }
  }
  return { allowed: true, reason: 'ok' }
}

function pickEnum(value, allowed, fallback) {
  const key = String(value || '').trim()
  return allowed.has(key) ? key : fallback
}

function asUuidOrNull(value) {
  const text = String(value || '').trim()
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(text)) {
    return null
  }
  return text
}

function asIntOrNull(value) {
  if (value == null || value === '') return null
  const n = Number(value)
  if (!Number.isFinite(n) || n < 0) return null
  return Math.floor(n)
}

function normalizeUsageRecord(input = {}) {
  const requestId = String(input.requestId || '').trim().slice(0, 128)
  const actorKind = pickEnum(input.actorKind, ACTOR_KINDS, null)
  const usage = providerUsageFromChunk(input.usage)
  let usageSource = pickEnum(input.usageSource, USAGE_SOURCES, usage ? 'provider' : 'absent')
  if (usage) usageSource = 'provider'
  if (!usage && usageSource === 'provider') usageSource = 'absent'

  return {
    requestId,
    actorKind,
    userId: actorKind === 'user' ? asUuidOrNull(input.userId) : null,
    guestRef: actorKind === 'guest' ? hashOpaqueRef(input.guestRef || input.guestSessionToken) : null,
    conversationId: asUuidOrNull(input.conversationId),
    modeId: input.modeId ? String(input.modeId).slice(0, 64) : null,
    model: input.model ? String(input.model).slice(0, 80) : null,
    promptTokens: usage ? asIntOrNull(usage.prompt_tokens) : null,
    completionTokens: usage ? asIntOrNull(usage.completion_tokens) : null,
    totalTokens: usage ? asIntOrNull(usage.total_tokens) : null,
    cachedInputTokens: usage ? asIntOrNull(usage.cached_tokens) : null,
    reasoningTokens: usage ? asIntOrNull(usage.reasoning_tokens) : null,
    usageSource,
    usageReported: Boolean(usage) && usageSource === 'provider',
    generationStatus: pickEnum(input.generationStatus, GENERATION_STATUSES, 'incomplete'),
    deliveryStatus: pickEnum(input.deliveryStatus, DELIVERY_STATUSES, 'unknown'),
    providerSuccess: Boolean(input.providerSuccess),
    endpoint: input.endpoint ? String(input.endpoint).slice(0, 64) : null,
    providerRequestId: input.providerRequestId
      ? String(input.providerRequestId).slice(0, 128)
      : null,
  }
}

let schemaReady = null

async function ensureGenerationUsageTable(query = db.query, env = process.env) {
  if (env.NODE_ENV === 'production') return { ensured: false, reason: 'production' }
  const decision = writeDecision(env)
  if (!decision.allowed) return { ensured: false, reason: decision.reason }
  if (!schemaReady) {
    schemaReady = (async () => {
      await query(CREATE_TABLE_SQL)
      for (const sql of CREATE_INDEX_SQL) {
        await query(sql)
      }
      return { ensured: true, reason: 'ok' }
    })().catch((error) => {
      schemaReady = null
      throw error
    })
  }
  return schemaReady
}

function resetGenerationUsageSchemaCache() {
  schemaReady = null
}

const UPSERT_SQL = `
INSERT INTO generation_usage (
  request_id, actor_kind, user_id, guest_ref, conversation_id, mode_id, model,
  prompt_tokens, completion_tokens, total_tokens, cached_input_tokens, reasoning_tokens,
  usage_source, usage_reported, generation_status, delivery_status, provider_success,
  endpoint, provider_request_id
) VALUES (
  $1,$2,$3,$4,$5,$6,$7,
  $8,$9,$10,$11,$12,
  $13,$14,$15,$16,$17,
  $18,$19
)
ON CONFLICT (request_id) DO UPDATE SET
  actor_kind = COALESCE(generation_usage.actor_kind, EXCLUDED.actor_kind),
  user_id = COALESCE(generation_usage.user_id, EXCLUDED.user_id),
  guest_ref = COALESCE(generation_usage.guest_ref, EXCLUDED.guest_ref),
  conversation_id = COALESCE(generation_usage.conversation_id, EXCLUDED.conversation_id),
  mode_id = COALESCE(generation_usage.mode_id, EXCLUDED.mode_id),
  model = COALESCE(EXCLUDED.model, generation_usage.model),
  prompt_tokens = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.prompt_tokens
    ELSE EXCLUDED.prompt_tokens
  END,
  completion_tokens = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.completion_tokens
    ELSE EXCLUDED.completion_tokens
  END,
  total_tokens = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.total_tokens
    ELSE EXCLUDED.total_tokens
  END,
  cached_input_tokens = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.cached_input_tokens
    ELSE EXCLUDED.cached_input_tokens
  END,
  reasoning_tokens = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.reasoning_tokens
    ELSE EXCLUDED.reasoning_tokens
  END,
  usage_source = CASE
    WHEN generation_usage.usage_reported THEN generation_usage.usage_source
    ELSE EXCLUDED.usage_source
  END,
  usage_reported = generation_usage.usage_reported OR EXCLUDED.usage_reported,
  generation_status = CASE
    WHEN generation_usage.generation_status = 'completed' THEN generation_usage.generation_status
    ELSE EXCLUDED.generation_status
  END,
  delivery_status = CASE
    WHEN generation_usage.delivery_status = 'delivered' THEN generation_usage.delivery_status
    ELSE EXCLUDED.delivery_status
  END,
  provider_success = generation_usage.provider_success OR EXCLUDED.provider_success,
  endpoint = COALESCE(generation_usage.endpoint, EXCLUDED.endpoint),
  provider_request_id = COALESCE(generation_usage.provider_request_id, EXCLUDED.provider_request_id),
  updated_at = now()
RETURNING request_id, usage_reported, generation_status, delivery_status
`

async function recordGenerationUsage(input = {}, deps = {}) {
  const query = deps.query || db.query
  const env = deps.env || process.env
  const record = normalizeUsageRecord(input)
  if (!record.requestId || !record.actorKind) {
    return { persisted: false, reason: 'invalid_record' }
  }

  const decision = writeDecision(env)
  if (!decision.allowed) {
    console.warn('[generationUsage] skip persist:', decision.reason, record.requestId)
    return { persisted: false, reason: decision.reason, record }
  }

  try {
    await ensureGenerationUsageTable(query, env)
    const result = await query(UPSERT_SQL, [
      record.requestId,
      record.actorKind,
      record.userId,
      record.guestRef,
      record.conversationId,
      record.modeId,
      record.model,
      record.promptTokens,
      record.completionTokens,
      record.totalTokens,
      record.cachedInputTokens,
      record.reasoningTokens,
      record.usageSource,
      record.usageReported,
      record.generationStatus,
      record.deliveryStatus,
      record.providerSuccess,
      record.endpoint,
      record.providerRequestId,
    ])
    return {
      persisted: true,
      reason: 'ok',
      requestId: result.rows?.[0]?.request_id || record.requestId,
      record,
    }
  } catch (error) {
    console.error('[generationUsage] persist failed', {
      requestId: record.requestId,
      code: error?.code || null,
      message: String(error?.message || 'unknown').slice(0, 180),
    })
    return { persisted: false, reason: 'database_error', code: error?.code || null, record }
  }
}

module.exports = {
  PRIMARY_ENDPOINT_MARKER,
  PRIMARY_BRANCH_ID,
  CREATE_GENERATION_USAGE_SQL,
  hashOpaqueRef,
  looksLikePrimaryDatabaseUrl,
  writeDecision,
  normalizeUsageRecord,
  ensureGenerationUsageTable,
  resetGenerationUsageSchemaCache,
  recordGenerationUsage,
}

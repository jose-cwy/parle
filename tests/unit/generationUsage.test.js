const test = require('node:test')
const assert = require('node:assert/strict')
const {
  hashOpaqueRef,
  writeDecision,
  normalizeUsageRecord,
  recordGenerationUsage,
  resetGenerationUsageSchemaCache,
} = require('../../lib/parle/generationUsage')
const { summarizeGenerationUsage, parsePrices } = require('../../lib/parle/generationUsageReport')

const DEV_ENV = {
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://parle@127.0.0.1:5432/parle_usage',
}

function mergeRow(existing, incoming) {
  if (!existing) return { ...incoming }
  return {
    ...existing,
    prompt_tokens: existing.usage_reported ? existing.prompt_tokens : incoming.prompt_tokens,
    completion_tokens: existing.usage_reported ? existing.completion_tokens : incoming.completion_tokens,
    total_tokens: existing.usage_reported ? existing.total_tokens : incoming.total_tokens,
    usage_source: existing.usage_reported ? existing.usage_source : incoming.usage_source,
    usage_reported: existing.usage_reported || incoming.usage_reported,
    generation_status:
      existing.generation_status === 'completed'
        ? existing.generation_status
        : incoming.generation_status,
    delivery_status:
      existing.delivery_status === 'delivered'
        ? existing.delivery_status
        : incoming.delivery_status,
    provider_success: existing.provider_success || incoming.provider_success,
  }
}

function memoryDb() {
  const rows = new Map()
  return {
    rows,
    async query(sql, params) {
      if (/CREATE/i.test(sql)) return { rows: [] }
      if (/INSERT INTO generation_usage/i.test(sql)) {
        const incoming = {
          request_id: params[0],
          actor_kind: params[1],
          user_id: params[2],
          guest_ref: params[3],
          conversation_id: params[4],
          mode_id: params[5],
          model: params[6],
          prompt_tokens: params[7],
          completion_tokens: params[8],
          total_tokens: params[9],
          cached_input_tokens: params[10],
          reasoning_tokens: params[11],
          usage_source: params[12],
          usage_reported: params[13],
          generation_status: params[14],
          delivery_status: params[15],
          provider_success: params[16],
        }
        const next = mergeRow(rows.get(params[0]), incoming)
        rows.set(params[0], next)
        return { rows: [next] }
      }
      throw new Error(`unexpected sql ${String(sql).slice(0, 48)}`)
    },
  }
}

test('writeDecision refuses documented primary Neon endpoint', () => {
  const decision = writeDecision({
    DATABASE_URL: 'postgresql://neondb_owner@ep-ancient-firefly-apt9ih8w-pooler.c-7.us-east-1.aws.neon.tech/neondb',
  })
  assert.equal(decision.allowed, false)
  assert.equal(decision.reason, 'refused_primary')
})

test('guest refs are hashed and never store a raw IP', () => {
  const record = normalizeUsageRecord({
    requestId: 'guest-1',
    actorKind: 'guest',
    guestSessionToken: '127.0.0.1',
    usageSource: 'absent',
    generationStatus: 'completed',
    deliveryStatus: 'delivered',
  })
  assert.equal(record.guestRef, hashOpaqueRef('127.0.0.1'))
  assert.notEqual(record.guestRef, '127.0.0.1')
  assert.equal(record.userId, null)
})

test('absent provider usage is not labelled billed', () => {
  const record = normalizeUsageRecord({
    requestId: 'req-1',
    actorKind: 'user',
    userId: '11111111-1111-4111-8111-111111111111',
    usageSource: 'provider',
    generationStatus: 'completed',
  })
  assert.equal(record.usageReported, false)
  assert.equal(record.usageSource, 'absent')
  assert.equal(record.promptTokens, null)
})

test('cached input tokens are kept separate from prompt totals', () => {
  const record = normalizeUsageRecord({
    requestId: 'req-2',
    actorKind: 'user',
    userId: '11111111-1111-4111-8111-111111111111',
    usage: {
      prompt_tokens: 200,
      completion_tokens: 40,
      total_tokens: 240,
      prompt_tokens_details: { cached_tokens: 80 },
      completion_tokens_details: { reasoning_tokens: 5 },
    },
  })
  assert.equal(record.usageReported, true)
  assert.equal(record.usageSource, 'provider')
  assert.equal(record.promptTokens, 200)
  assert.equal(record.cachedInputTokens, 80)
  assert.equal(record.reasoningTokens, 5)
  assert.equal(record.totalTokens, 240)
})

test('idempotent upsert keeps first billed tokens and later delivery', async () => {
  resetGenerationUsageSchemaCache()
  const db = memoryDb()
  const base = {
    requestId: 'same-id',
    actorKind: 'guest',
    guestSessionToken: 'sess-a',
    modeId: 'cross',
    model: 'gpt-6-luna',
    usage: { prompt_tokens: 10, completion_tokens: 4, total_tokens: 14 },
    generationStatus: 'completed',
    deliveryStatus: 'unknown',
    providerSuccess: true,
  }
  const first = await recordGenerationUsage(base, { query: db.query, env: DEV_ENV })
  const second = await recordGenerationUsage(
    {
      ...base,
      usage: { prompt_tokens: 999, completion_tokens: 999, total_tokens: 1998 },
      deliveryStatus: 'delivered',
    },
    { query: db.query, env: DEV_ENV },
  )
  assert.equal(first.persisted, true)
  assert.equal(second.persisted, true)
  assert.equal(db.rows.size, 1)
  const row = db.rows.get('same-id')
  assert.equal(row.prompt_tokens, 10)
  assert.equal(row.completion_tokens, 4)
  assert.equal(row.delivery_status, 'delivered')
})

test('database 28P01 does not fabricate a persisted row', async () => {
  resetGenerationUsageSchemaCache()
  const result = await recordGenerationUsage(
    {
      requestId: 'fail-1',
      actorKind: 'guest',
      guestSessionToken: 'sess',
      generationStatus: 'completed',
      deliveryStatus: 'delivered',
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 },
    },
    {
      env: DEV_ENV,
      query: async () => {
        const error = new Error('password authentication failed for user "neondb_owner"')
        error.code = '28P01'
        throw error
      },
    },
  )
  assert.equal(result.persisted, false)
  assert.equal(result.reason, 'database_error')
  assert.equal(result.code, '28P01')
})

test('primary writes are skipped even if a query is supplied', async () => {
  const result = await recordGenerationUsage(
    {
      requestId: 'primary-1',
      actorKind: 'user',
      userId: '11111111-1111-4111-8111-111111111111',
      generationStatus: 'completed',
    },
    {
      env: {
        DATABASE_URL: 'postgresql://neondb_owner@ep-ancient-firefly-apt9ih8w-pooler.c-7.us-east-1.aws.neon.tech/neondb',
      },
      query: async () => {
        throw new Error('should not query primary')
      },
    },
  )
  assert.equal(result.persisted, false)
  assert.equal(result.reason, 'refused_primary')
})

test('usage report omits money unless prices are supplied', () => {
  const summary = summarizeGenerationUsage([
    {
      generation_status: 'completed',
      provider_success: true,
      usage_reported: true,
      prompt_tokens: 100,
      completion_tokens: 20,
      total_tokens: 120,
    },
    {
      generation_status: 'error',
      provider_success: false,
      usage_reported: false,
      prompt_tokens: null,
      completion_tokens: null,
      total_tokens: null,
    },
  ])
  assert.equal(summary.successfulGenerations, 1)
  assert.equal(summary.missingUsagePercent, 50)
  assert.equal(summary.errorRatePercent, 50)
  assert.equal(summary.averageInputTokens, 100)
  assert.equal(summary.estimatedCostUsd, null)
  assert.equal(summary.costLabel, 'omitted_no_price')
  assert.equal(parsePrices({}), null)
})

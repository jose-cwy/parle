const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildChatCompletionsBody,
  accountedUsage,
  isGpt6Luna,
  resolveModel,
  apiKeyStatus,
  resolveApiKey,
  redactSecrets,
} = require('../../lib/openai')

test('production default model is gpt-6-luna with think-compatible body', () => {
  const previous = process.env.OPENAI_MODEL
  const previousVision = process.env.OPENAI_VISION_MODEL
  delete process.env.OPENAI_MODEL
  delete process.env.OPENAI_VISION_MODEL
  try {
    assert.equal(resolveModel([], null), 'gpt-6-luna')
    const body = buildChatCompletionsBody({
      model: resolveModel([], null),
      messages: [{ role: 'user', content: 'hi' }],
      temperature: 0.65,
      stream: true,
    })
    assert.equal(body.model, 'gpt-6-luna')
    assert.equal(body.stream, true)
    assert.equal(body.stream_options?.include_usage, true)
    assert.equal(body.reasoning_effort, 'none')
    assert.equal(body.temperature, 0.65)
  } finally {
    if (previous == null) delete process.env.OPENAI_MODEL
    else process.env.OPENAI_MODEL = previous
    if (previousVision == null) delete process.env.OPENAI_VISION_MODEL
    else process.env.OPENAI_VISION_MODEL = previousVision
  }
})

test('gpt-6-luna chat completions keep temperature when reasoning effort is none', () => {
  assert.equal(isGpt6Luna('gpt-6-luna'), true)
  const body = buildChatCompletionsBody({
    model: 'gpt-6-luna',
    messages: [{ role: 'user', content: 'hi' }],
    temperature: 0.65,
  })
  assert.equal(body.model, 'gpt-6-luna')
  assert.equal(body.reasoning_effort, 'none')
  assert.equal(body.temperature, 0.65)
  assert.equal(body.stream, undefined)
})

test('gpt-6-luna streaming sets stream true and still uses effort none', () => {
  const body = buildChatCompletionsBody({
    model: 'gpt-6-luna',
    messages: [{ role: 'user', content: 'hi' }],
    temperature: 0.65,
    stream: true,
  })
  assert.equal(body.stream, true)
  assert.equal(body.stream_options?.include_usage, true)
  assert.equal(body.reasoning_effort, 'none')
  assert.equal(body.temperature, 0.65)
})

test('gpt-4o-mini does not send reasoning_effort', () => {
  const body = buildChatCompletionsBody({
    model: 'gpt-4o-mini',
    messages: [{ role: 'user', content: 'hi' }],
    temperature: 0.65,
  })
  assert.equal(body.reasoning_effort, undefined)
  assert.equal(body.temperature, 0.65)
})

test('token accounting records reasoning tokens without double-counting completion', () => {
  const usage = accountedUsage({
    prompt_tokens: 100,
    completion_tokens: 40,
    total_tokens: 140,
    completion_tokens_details: { reasoning_tokens: 12 },
  })
  assert.equal(usage.prompt_tokens, 100)
  assert.equal(usage.completion_tokens, 40)
  assert.equal(usage.reasoning_tokens, 12)
  assert.equal(usage.cached_tokens, 0)
  assert.equal(usage.total_tokens, 140)
})

test('placeholder and dummy keys are not treated as present credentials', () => {
  assert.equal(apiKeyStatus(''), 'missing')
  assert.equal(apiKeyStatus('sk-dummy-local-only'), 'placeholder')
  assert.equal(apiKeyStatus('sk-not-used'), 'placeholder')
  assert.equal(apiKeyStatus('placeholder-key'), 'placeholder')
  assert.equal(apiKeyStatus('sk-proj-abcdefghijklmnopqrstuvwxyz'), 'present')
})

test('redactSecrets never echoes raw API keys or bearer tokens', () => {
  const redacted = redactSecrets('key=sk-proj-abcdefghijklmnopqrstuvwxyz Bearer abc.def')
  assert.equal(redacted.includes('sk-proj-abcdefghijklmnopqrstuvwxyz'), false)
  assert.match(redacted, /sk-redacted/)
  assert.match(redacted, /Bearer \[redacted\]/)
})

test('production resolveApiKey does not read .env.local when process env is a placeholder', () => {
  const previousNode = process.env.NODE_ENV
  const previousKey = process.env.OPENAI_API_KEY
  process.env.NODE_ENV = 'production'
  process.env.OPENAI_API_KEY = 'sk-dummy-local-only'
  try {
    assert.equal(resolveApiKey(), 'sk-dummy-local-only')
    assert.equal(apiKeyStatus(resolveApiKey()), 'placeholder')
  } finally {
    process.env.NODE_ENV = previousNode
    if (previousKey == null) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previousKey
  }
})

test('development does not load a paid .env.local key unless separately authorized', () => {
  const previousNode = process.env.NODE_ENV
  const previousKey = process.env.OPENAI_API_KEY
  const previousAllow = process.env.PARLE_ALLOW_PAID_PROVIDER
  process.env.NODE_ENV = 'development'
  delete process.env.PARLE_ALLOW_PAID_PROVIDER
  try {
    process.env.OPENAI_API_KEY = 'sk-dummy-local-only'
    assert.equal(resolveApiKey(), 'sk-dummy-local-only')
    const fs = require('node:fs')
    const path = require('node:path')
    const envPath = path.join(process.cwd(), '.env.local')
    if (fs.existsSync(envPath)) {
      const line = fs.readFileSync(envPath, 'utf8').split(/\r?\n/).find((row) => row.startsWith('OPENAI_API_KEY='))
      if (line) {
        let local = line.slice('OPENAI_API_KEY='.length).trim()
        if ((local.startsWith('"') && local.endsWith('"')) || (local.startsWith("'") && local.endsWith("'"))) {
          local = local.slice(1, -1)
        }
        if (local && !/dummy|placeholder|not-used|sk-not/i.test(local)) {
          process.env.OPENAI_API_KEY = local
          assert.equal(resolveApiKey(), '')
        }
      }
    }
  } finally {
    process.env.NODE_ENV = previousNode
    if (previousKey == null) delete process.env.OPENAI_API_KEY
    else process.env.OPENAI_API_KEY = previousKey
    if (previousAllow == null) delete process.env.PARLE_ALLOW_PAID_PROVIDER
    else process.env.PARLE_ALLOW_PAID_PROVIDER = previousAllow
  }
})

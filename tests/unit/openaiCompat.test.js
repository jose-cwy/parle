const test = require('node:test')
const assert = require('node:assert/strict')
const {
  buildChatCompletionsBody,
  accountedUsage,
  isGpt6Luna,
  resolveModel,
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
  assert.equal(usage.total_tokens, 140)
})

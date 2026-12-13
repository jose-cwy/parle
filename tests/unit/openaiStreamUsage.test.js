const test = require('node:test')
const assert = require('node:assert/strict')
const {
  classifyStreamPayload,
  providerUsageFromChunk,
  buildChatCompletionsBody,
} = require('../../lib/openai')
const { streamChatReply } = require('../../lib/parle/chatStreamResponse')

function fakeRes() {
  const chunks = []
  return {
    statusCode: 0,
    headers: {},
    writableEnded: false,
    chunks,
    setHeader(key, value) {
      this.headers[key] = value
    },
    flushHeaders() {},
    write(chunk) {
      chunks.push(String(chunk))
    },
    end() {
      this.writableEnded = true
    },
  }
}

test('stream completions request includes final usage reporting', () => {
  const body = buildChatCompletionsBody({
    model: 'gpt-6-luna',
    messages: [{ role: 'user', content: 'hi' }],
    stream: true,
  })
  assert.deepEqual(body.stream_options, { include_usage: true })
})

test('non-stream completions do not send stream_options', () => {
  const body = buildChatCompletionsBody({
    model: 'gpt-6-luna',
    messages: [{ role: 'user', content: 'hi' }],
  })
  assert.equal(body.stream_options, undefined)
})

test('usage-only stream chunk is classified without treating it as billed if empty', () => {
  const classified = classifyStreamPayload({
    id: 'chatcmpl-1',
    model: 'gpt-6-luna',
    choices: [],
    usage: { prompt_tokens: 81, completion_tokens: 12, total_tokens: 93 },
  })
  assert.equal(classified.delta, '')
  assert.equal(providerUsageFromChunk(classified.usage).prompt_tokens, 81)
  assert.equal(providerUsageFromChunk(null), null)
})

test('successful stream records provider usage and delivered status', async () => {
  const captured = []
  async function* stream() {
    yield { type: 'delta', text: 'hello' }
    yield {
      type: 'meta',
      usage: { prompt_tokens: 50, completion_tokens: 8, total_tokens: 58 },
      model: 'gpt-6-luna',
      providerRequestId: 'chatcmpl-live',
    }
  }
  const result = await streamChatReply(fakeRes(), {
    messages: [],
    streamFn: stream,
    requestId: 'guest-ok',
    modeId: 'vent',
    usageContext: { actorKind: 'guest', guestSessionToken: 'sess', modeId: 'vent' },
    recordUsage: async (row) => {
      captured.push(row)
      return { persisted: true, record: row }
    },
  })
  assert.equal(result.aborted, false)
  assert.equal(result.usageSource, 'provider')
  assert.equal(captured.at(-1).usageSource, 'provider')
  assert.equal(captured.at(-1).generationStatus, 'completed')
  assert.equal(captured.at(-1).deliveryStatus, 'delivered')
  assert.equal(captured.at(-1).usage.prompt_tokens, 50)
})

test('missing usage metadata is stored as absent, not estimated', async () => {
  const captured = []
  async function* stream() {
    yield 'only text'
  }
  const result = await streamChatReply(fakeRes(), {
    messages: [],
    streamFn: stream,
    requestId: 'guest-absent',
    usageContext: { actorKind: 'guest', guestSessionToken: 'sess', modeId: 'cross' },
    recordUsage: async (row) => {
      captured.push(row)
      return { persisted: true }
    },
  })
  assert.equal(result.usageSource, 'absent')
  assert.equal(captured[0].usageSource, 'absent')
  assert.equal(captured[0].usage, null)
})

test('provider error records error status without duplicating a success row', async () => {
  const captured = []
  async function* stream() {
    throw Object.assign(new Error('OpenAI error 500'), { status: 500 })
  }
  const result = await streamChatReply(fakeRes(), {
    messages: [],
    streamFn: stream,
    requestId: 'guest-err',
    usageContext: { actorKind: 'guest', guestSessionToken: 'sess', modeId: 'logical' },
    recordUsage: async (row) => {
      captured.push(row)
      return { persisted: true }
    },
  })
  assert.equal(result.providerError, true)
  assert.equal(captured.length, 1)
  assert.equal(captured[0].generationStatus, 'error')
  assert.equal(captured[0].usageSource, 'unavailable')
  assert.equal(captured[0].providerSuccess, false)
})

test('interrupted stream is not treated as a successful generation', async () => {
  const captured = []
  const res = fakeRes()
  res.write = () => {
    throw new Error('client gone')
  }
  async function* stream() {
    yield 'partial'
  }
  const result = await streamChatReply(res, {
    messages: [],
    streamFn: stream,
    requestId: 'guest-abort',
    usageContext: { actorKind: 'user', userId: '11111111-1111-4111-8111-111111111111', modeId: 'emotional' },
    recordUsage: async (row) => {
      captured.push(row)
      return { persisted: true }
    },
  })
  assert.equal(result.aborted, true)
  assert.equal(captured[0].generationStatus, 'interrupted')
  assert.equal(captured[0].deliveryStatus, 'not_delivered')
})

test('four selectable modes can be recorded independently', async () => {
  const captured = []
  for (const modeId of ['cross', 'emotional', 'logical', 'vent']) {
    async function* stream() {
      yield `${modeId}-ok`
    }
    await streamChatReply(fakeRes(), {
      messages: [],
      streamFn: stream,
      requestId: `mode-${modeId}`,
      modeId,
      usageContext: { actorKind: 'guest', guestSessionToken: 'sess', modeId },
      recordUsage: async (row) => {
        captured.push(row)
        return { persisted: true }
      },
    })
  }
  assert.deepEqual(
    captured.map((row) => row.modeId),
    ['cross', 'emotional', 'logical', 'vent'],
  )
})

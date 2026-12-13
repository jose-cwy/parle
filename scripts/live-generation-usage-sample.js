#!/usr/bin/env node
/**
 * One live Chat Completions stream to print provider usage metadata.
 * Does not write to the primary database.
 */
const { openaiChatStream, resolveApiKey, apiKeyStatus, providerUsageFromChunk, resolveModel } = require('../lib/openai')

async function main() {
  if (apiKeyStatus(resolveApiKey()) !== 'present') {
    console.log(JSON.stringify({ ok: false, reason: 'missing_api_key' }))
    process.exit(2)
  }
  const model = resolveModel([], null)
  let text = ''
  let usage = null
  let streamModel = model
  const started = Date.now()
  for await (const chunk of openaiChatStream({
    messages: [
      { role: 'system', content: 'Reply with exactly the word ok.' },
      { role: 'user', content: 'ok' },
    ],
    temperature: 0.65,
    requestId: 'live-usage-sample',
  })) {
    if (chunk?.type === 'delta') text += chunk.text
    if (chunk?.type === 'meta') {
      usage = chunk.usage
      if (chunk.model) streamModel = chunk.model
    }
  }
  const accounted = providerUsageFromChunk(usage)
  console.log(JSON.stringify({
    ok: true,
    model: streamModel,
    usageSource: accounted ? 'provider' : 'absent',
    usageReported: Boolean(accounted),
    usage: accounted,
    replyChars: text.trim().length,
    durationMs: Date.now() - started,
    cost: 'omitted_unverified',
  }, null, 2))
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    status: error.status || null,
    code: error.code || error.providerCode || null,
    message: String(error.message || error).slice(0, 240),
  }))
  process.exit(1)
})

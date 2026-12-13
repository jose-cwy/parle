const { buildChatCompletionsBody, accountedUsage } = require('../../openai')

async function liveComplete(
  apiKey,
  { messages, temperature = 0.65, model = 'gpt-4o-mini', stream = false } = {},
) {
  if (!apiKey) {
    const err = new Error('Dedicated eval apiKey missing')
    err.code = 'EVAL_NO_PROVIDER'
    throw err
  }
  const started = Date.now()
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(
      buildChatCompletionsBody({
        model,
        messages,
        temperature,
        stream: Boolean(stream),
      }),
    ),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const err = new Error(`OpenAI error ${res.status}`)
    err.status = res.status
    err.bodyPreview = String(text).slice(0, 80)
    throw err
  }
  const data = await res.json()
  return {
    content: String(data?.choices?.[0]?.message?.content || '').trim(),
    usage: accountedUsage(data.usage || null),
    model: data.model || model,
    latencyMs: Date.now() - started,
    reasoningEffort: buildChatCompletionsBody({ model, messages, temperature }).reasoning_effort || null,
  }
}

module.exports = { liveComplete }

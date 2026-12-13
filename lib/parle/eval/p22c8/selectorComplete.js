const { buildChatCompletionsBody, accountedUsage } = require('../../../openai')

async function selectorComplete(apiKey, { messages, temperature, model }) {
  if (!apiKey) {
    const err = new Error('Dedicated eval apiKey missing')
    err.code = 'EVAL_NO_PROVIDER'
    throw err
  }
  const started = Date.now()
  const base = buildChatCompletionsBody({
    model,
    messages,
    temperature,
    stream: false,
  })
  const body = { ...base, response_format: { type: 'json_object' } }
  const res = await fetch('https://api.openai.com/v1/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const err = new Error(`OpenAI error ${res.status}`)
    err.status = res.status
    err.bodyPreview = String(text).slice(0, 120)
    throw err
  }
  const data = await res.json()
  return {
    content: String(data?.choices?.[0]?.message?.content || '').trim(),
    usage: accountedUsage(data.usage || null),
    model: data.model || model,
    latencyMs: Date.now() - started,
  }
}

module.exports = { selectorComplete }

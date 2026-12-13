#!/usr/bin/env node
const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3000'
const { buildChatCompletionMessages } = require('../lib/parle/chatComplete')

const MODES = [
  { id: 'cross', label: 'Active mode: Cross-Mode', text: 'i miss her' },
  { id: 'emotional', label: 'Active mode: Emotional Support', text: 'I feel lonely tonight.' },
  { id: 'logical', label: 'Active mode: Logical Advice', text: 'She said she only sees me as a friend. Should I move on?' },
  { id: 'vent', label: 'Active mode: Just Vent', text: 'BRO I REALLY THOUGHT SHE LIKED ME BACK' },
]

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function parseSse(res) {
  const raw = await res.text()
  let reply = ''
  let error = null
  let partial = false
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    try {
      const payload = JSON.parse(line.slice(5).trim())
      if (payload.delta) reply += payload.delta
      if (payload.reply) reply = payload.reply
      if (payload.error) error = payload.error
      if (payload.partial) partial = true
    } catch {
      /* ignore */
    }
  }
  return { reply: String(reply).trim(), error, partial }
}

async function sendMode(mode) {
  const res = await fetch(`${BASE}/api/chat/guest-send`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Origin: 'http://localhost:3000',
    },
    body: JSON.stringify({
      text: mode.text,
      modeId: mode.id,
      messages: [],
    }),
  })
  const contentType = res.headers.get('content-type') || ''
  const requestId = res.headers.get('x-parle-request-id') || ''
  if (res.status === 429) {
    return { id: mode.id, ok: false, status: 429, error: 'rate_limited', requestId, preview: '' }
  }
  if (!contentType.includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}))
    return {
      id: mode.id,
      ok: false,
      status: res.status,
      error: data.error || 'non_sse',
      requestId,
      preview: '',
    }
  }
  const parsed = await parseSse(res)
  const preview = parsed.reply.slice(0, 160)
  return {
    id: mode.id,
    ok: res.ok && !parsed.error && Boolean(parsed.reply),
    status: res.status,
    error: parsed.error,
    requestId,
    preview,
    hiccup: /hiccuped/i.test(parsed.reply),
  }
}

function modePromptCheck(mode) {
  const messages = buildChatCompletionMessages({
    modeId: mode.id,
    userText: mode.text,
    conversationHistory: [],
    memoryEnabled: false,
  })
  const system = messages
    .filter((m) => m.role === 'system')
    .map((m) => m.content)
    .join('\n')
  return system.includes(mode.label)
}

async function main() {
  const promptOk = MODES.map((mode) => ({ id: mode.id, promptIncludesMode: modePromptCheck(mode) }))
  const live = []
  for (let i = 0; i < MODES.length; i += 1) {
    const mode = MODES[i]
    let result = await sendMode(mode)
    if (result.status === 429) {
      await sleep(65_000)
      result = await sendMode(mode)
    }
    live.push(result)
    if (i < MODES.length - 1) await sleep(8_000)
  }
  console.log(JSON.stringify({ promptOk, live }, null, 2))
  const failed = live.some((row) => !row.ok) || promptOk.some((row) => !row.promptIncludesMode)
  process.exit(failed ? 1 : 0)
}

main().catch((error) => {
  console.error(error.message || error)
  process.exit(1)
})

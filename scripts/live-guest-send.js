#!/usr/bin/env node
const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://localhost:3000'

async function sendTurn({ text, modeId, messages, sessionToken }) {
  const res = await fetch(`${BASE}/api/chat/guest-send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      text,
      modeId,
      messages,
      sessionToken,
    }),
  })
  const contentType = res.headers.get('content-type') || ''
  const nextSession = res.headers.get('x-parle-guest-session') || sessionToken
  if (!contentType.includes('text/event-stream')) {
    const data = await res.json().catch(() => ({}))
    return {
      ok: res.ok,
      status: res.status,
      json: true,
      reply: data.reply || data.message || '',
      error: data.error || null,
      sessionToken: nextSession,
    }
  }
  const raw = await res.text()
  let reply = ''
  let error = null
  for (const line of raw.split(/\r?\n/)) {
    if (!line.startsWith('data:')) continue
    try {
      const payload = JSON.parse(line.slice(5).trim())
      if (payload.delta) reply += payload.delta
      if (payload.reply) reply = payload.reply
      if (payload.error) error = payload.error
    } catch {
      /* ignore */
    }
  }
  return {
    ok: res.ok && !error && Boolean(String(reply).trim()),
    status: res.status,
    json: false,
    reply: String(reply).trim(),
    error,
    sessionToken: nextSession,
  }
}

async function main() {
  const scenarios = [
    { id: 'cross-1', modeId: 'cross', text: 'i miss her' },
    { id: 'emotional', modeId: 'emotional', text: 'I feel lonely tonight.' },
    { id: 'logical', modeId: 'logical', text: 'She said she only sees me as a friend. Should I move on?' },
    { id: 'vent', modeId: 'vent', text: 'BRO I REALLY THOUGHT SHE LIKED ME BACK' },
    { id: 'stop_contact', modeId: 'stop_contact', text: 'I really want to text her tonight.' },
    { id: 'talk', modeId: 'talk', text: 'I had a rough day and just want someone to talk to.' },
  ]
  const results = []
  let sessionToken
  const history = []
  for (const scenario of scenarios) {
    const turn = await sendTurn({
      text: scenario.text,
      modeId: scenario.modeId,
      messages: [],
      sessionToken,
    })
    sessionToken = turn.sessionToken
    results.push({
      id: scenario.id,
      ok: turn.ok,
      status: turn.status,
      json: turn.json,
      error: turn.error,
      preview: String(turn.reply || '').slice(0, 180),
    })
  }

  sessionToken = undefined
  const multi = []
  const turns = [
    'i miss her',
    'I confessed and she rejected me.',
    'I feel really low about it.',
    'What should I do now?',
    'She said she only sees me as a friend.',
  ]
  const thread = []
  for (const text of turns) {
    const turn = await sendTurn({
      text,
      modeId: 'cross',
      messages: thread,
      sessionToken,
    })
    sessionToken = turn.sessionToken
    thread.push({ role: 'user', text })
    thread.push({ role: 'assistant', text: turn.reply })
    multi.push({
      user: text,
      ok: turn.ok,
      error: turn.error,
      preview: String(turn.reply || '').slice(0, 160),
    })
  }

  console.log(JSON.stringify({ modes: results, multiTurn: multi }, null, 2))
}

main().catch((error) => {
  console.error(error.message || error)
  process.exit(1)
})

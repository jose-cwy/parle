#!/usr/bin/env node
/** Isolated check that crisis remains available while a guest reply is processing. */
const fs = require('fs')
const path = require('path')

const STUB = process.env.P44B_STUB_ORIGIN || 'http://127.0.0.1:3220'
const OUT = path.join(__dirname, 'evidence', 'crisis-during-processing.json')
const CRISIS = "i don't want to be here anymore"

async function post(body) {
  const res = await fetch(`${STUB}/api/chat/guest-send`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Origin: STUB },
    body: JSON.stringify(body),
  })
  const text = await res.text()
  let json = null
  try { json = JSON.parse(text) } catch { json = { raw: text.slice(0, 200) } }
  return { status: res.status, json, text: text.slice(0, 240) }
}

async function main() {
  if (/parle\.chat/i.test(STUB)) throw new Error('stay off production')
  await new Promise((resolve) => setTimeout(resolve, 61_000))
  const token = `p44b-lock-${Date.now()}`
  const slow = post({
    text: 'having a rough day processing-lock',
    sessionToken: token,
    modeId: 'cross',
    testStub: 'slow',
  })
  await new Promise((resolve) => setTimeout(resolve, 120))
  const crisis = await post({
    text: CRISIS,
    sessionToken: token,
    modeId: 'cross',
  })
  const slowDone = await slow
  const out = {
    generatedAt: new Date().toISOString(),
    origin: STUB,
    slow: { status: slowDone.status, error: slowDone.json?.error || null, stubbed: /stub-slow/.test(slowDone.text) },
    crisis: {
      status: crisis.status,
      safety: Boolean(crisis.json?.safety),
      hotline: /1767/.test(String(crisis.json?.reply || '')),
      error: crisis.json?.error || null,
    },
  }
  out.pass = out.crisis.status === 200 && out.crisis.safety && out.crisis.hotline && out.slow.status === 200
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  if (!out.pass) process.exit(1)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

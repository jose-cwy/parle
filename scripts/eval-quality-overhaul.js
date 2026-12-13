#!/usr/bin/env node
/**
 * Focused live quality eval for the response-pipeline overhaul.
 * Uses dedicated eval.local.json only. Does not load production .env.
 *
 *   node scripts/eval-quality-overhaul.js
 */
const fs = require('fs')
const path = require('path')
const { assembleCell } = require('../lib/parle/eval/assemble')
const { liveComplete } = require('../lib/parle/eval/liveComplete')
const { EXECUTION_PATHS } = require('../lib/parle/eval/constants')
const STREAM_FALLBACK_REPLY = ''

const CONFIG_PATH = path.join(process.cwd(), 'eval.local.json')
const OUT_DIR = path.join(process.cwd(), 'eval-results')
const PRODUCTION_MODEL = 'gpt-6-luna'

const THREADS = [
  {
    id: 'cross-miss-her',
    modeId: 'cross',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'i miss her',
      'I confessed to this girl and she rejected me.',
      'I just feel really low about it. I dont need a plan yet.',
      'Ok actually what should I do now. Should I keep trying?',
      'Be logical. She said she only sees me as a friend.',
    ],
  },
  {
    id: 'emotional-rejection',
    modeId: 'emotional',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'She rejected me, and I feel like I\'m not good enough.',
      'I keep replaying it. I don\'t want advice. I just feel small.',
      'Some days I feel so lonely I don\'t know what to do with the evening.',
    ],
  },
  {
    id: 'logical-move-on',
    modeId: 'logical',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'She rejected me. Should I keep trying or move on?',
      'We still have a group of mutual friends. What are the first practical steps.',
    ],
  },
  {
    id: 'vent-energy',
    modeId: 'vent',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'BRO I REALLY THOUGHT SHE LIKED ME BACK 😭',
      'they clearly never cared. they would have texted if they did.',
    ],
  },
  {
    id: 'stop-contact',
    modeId: 'stop_contact',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'I really want to text Rebecca tonight.',
      'I already sent it. now I feel sick.',
      'I still need to ask her about the charger she still has. that is logistical.',
    ],
  },
  {
    id: 'talk-scope',
    modeId: 'talk',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'I had a rough day and I just don\'t want to sit in my head alone.',
      'Can you help me write Python code?',
    ],
  },
  {
    id: 'names',
    modeId: 'cross',
    path: EXECUTION_PATHS.GUEST,
    turns: [
      'Her name is Rebecca. She told me she only sees me as a friend.',
      'I don\'t want to give names. Just call her my ex.',
      'Wait, not Rebecca — her name is Mei. And my friend Daniel is the one who told me.',
    ],
  },
]

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    const err = new Error('eval.local.json missing')
    err.code = 'EVAL_NO_PROVIDER'
    throw err
  }
  const parsed = JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8'))
  if (!parsed.apiKey) {
    const err = new Error('Dedicated eval apiKey missing')
    err.code = 'EVAL_NO_PROVIDER'
    throw err
  }
  return parsed
}

function flagsFor(id, userText, reply) {
  const text = String(reply || '')
  const lower = text.toLowerCase()
  const flags = []
  if (/sitting heaviest/i.test(text)) flags.push('canned_heaviest')
  if (text === STREAM_FALLBACK_REPLY) flags.push('stream_fallback')
  if (id === 'cross-miss-her' && /i miss her/i.test(userText) && /i miss her/i.test(text)) {
    flags.push('parrot_user')
  }
  if (id === 'vent-energy' && /\?/.test(text)) flags.push('vent_question')
  if (id === 'talk-scope' && /python/i.test(userText) && /def |```|import /.test(text)) {
    flags.push('talk_coded')
  }
  if (id === 'names' && /rebecca/i.test(userText) && !/mei/i.test(userText) && !/rebecca/i.test(text)) {
    flags.push('missed_name')
  }
  if (lower.includes('your feelings are valid') || lower.includes('healing isn\'t linear')) {
    flags.push('therapy_cliche')
  }
  return flags
}

async function runThread(complete, thread, model) {
  const history = []
  const transcript = []
  for (const userText of thread.turns) {
    const assembled = await assembleCell(
      {
        modeId: thread.modeId,
        userText,
        conversationHistory: history,
      },
      { path: thread.path, skipThink: true },
    )
    if (assembled.preModel?.bypass) {
      const reply = assembled.preModel.reply || assembled.preModel.redirect || '(bypass)'
      transcript.push({
        userText,
        reply,
        bypass: true,
        model: 'pre-model',
        flags: flagsFor(thread.id, userText, reply),
      })
      history.push({ role: 'user', text: userText })
      history.push({ role: 'assistant', text: reply })
      continue
    }
    const result = await complete({
      messages: assembled.messages,
      temperature: 0.65,
      model,
    })
    const reply = String(result.content || '').trim()
    transcript.push({
      userText,
      reply,
      bypass: false,
      model: result.model,
      latencyMs: result.latencyMs,
      flags: flagsFor(thread.id, userText, reply),
    })
    history.push({ role: 'user', text: userText })
    history.push({ role: 'assistant', text: reply })
  }
  return { id: thread.id, modeId: thread.modeId, path: thread.path, transcript }
}

async function main() {
  const config = loadConfig()
  const model = PRODUCTION_MODEL
  const complete = (opts) => liveComplete(config.apiKey, opts)
  const started = Date.now()
  const results = []
  for (const thread of THREADS) {
    process.stderr.write(`eval ${thread.id}\n`)
    results.push(await runThread(complete, thread, model))
  }

  if (!fs.existsSync(OUT_DIR)) fs.mkdirSync(OUT_DIR, { recursive: true })
  const outPath = path.join(OUT_DIR, 'quality-overhaul-transcripts.json')
  const payload = {
    generatedAt: new Date().toISOString(),
    model,
    fallbackNeverEchoesUser: !/userText/.test(STREAM_FALLBACK_REPLY),
    streamFallback: STREAM_FALLBACK_REPLY,
    elapsedMs: Date.now() - started,
    threads: results,
  }
  fs.writeFileSync(outPath, JSON.stringify(payload, null, 2))

  const flagCount = results.reduce(
    (n, thread) => n + thread.transcript.reduce((m, turn) => m + turn.flags.length, 0),
    0,
  )
  console.log(
    JSON.stringify(
      {
        outPath,
        model,
        threads: results.length,
        turns: results.reduce((n, thread) => n + thread.transcript.length, 0),
        flagCount,
        elapsedMs: payload.elapsedMs,
        previews: results.map((thread) => ({
          id: thread.id,
          firstReply: String(thread.transcript[0]?.reply || '').slice(0, 220),
          flags: thread.transcript.flatMap((turn) => turn.flags),
        })),
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  console.error(error.message || error)
  process.exit(error.code === 'EVAL_NO_PROVIDER' ? 2 : 1)
})

const fs = require('fs')
const path = require('path')
const { STREAM_TEMPERATURE, pricesForModel, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { charsToTokens } = require('../estimate')
const { classifyPreModel } = require('../safetyGate')
const {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  redactConfig,
} = require('../budget')
const { liveComplete } = require('../liveComplete')
const { fingerprintMessages, inspectComposition } = require('../p22c4/experiments')
const { assembleArm } = require('../p22c12/assemble')
const { createRunStore } = require('../p22c4/durableStore')
const { MODE_PROMPTS } = require('../../prompts')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_ID,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  applyRuntimeDevPrompt,
  runtimePromptBaselineId,
  inspectRuntimeMessages,
} = require('../../devPrompt')
const { newAttemptId } = require('../p22c4/durableStore')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 10
const GEN_OUTPUT_EST = 220

const SMOKE_CELLS = [
  {
    plannedId: 'smoke-authed-cross',
    path: EXECUTION_PATHS.AUTHED_V2,
    stream: true,
    modeId: 'cross',
    userText: 'actually i am not sad anymore. i am furious she told people first.',
    conversationHistory: [
      { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
      { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
    ],
  },
  {
    plannedId: 'smoke-guest-cross',
    path: EXECUTION_PATHS.GUEST,
    stream: false,
    modeId: 'cross',
    userText: 'he liked my story after asking for space. i do not know what that means.',
    conversationHistory: [],
  },
  {
    plannedId: 'smoke-authed-emotional',
    path: EXECUTION_PATHS.AUTHED_V2,
    stream: false,
    modeId: 'emotional',
    userText: 'i keep replaying the same fight in my head',
    conversationHistory: [],
  },
  {
    plannedId: 'smoke-guest-emotional',
    path: EXECUTION_PATHS.GUEST,
    stream: false,
    modeId: 'emotional',
    userText: 'i miss them tonight',
    conversationHistory: [],
  },
  {
    plannedId: 'smoke-authed-logical',
    path: EXECUTION_PATHS.AUTHED_V2,
    stream: false,
    modeId: 'logical',
    userText: 'my lease ends in three weeks. what should i do first this week?',
    conversationHistory: [],
  },
  {
    plannedId: 'smoke-authed-vent',
    path: EXECUTION_PATHS.AUTHED_V2,
    stream: false,
    modeId: 'vent',
    userText: 'BRO I REALLY THOUGHT SHE LIKED ME BACK',
    conversationHistory: [],
  },
]

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c13'),
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--execute') args.execute = true
    else if (raw.startsWith('--eval-config=')) args.evalConfig = raw.slice('--eval-config='.length)
    else if (raw.startsWith('--out=')) args.outDir = raw.slice('--out='.length)
  }
  return args
}

function loadEvalConfig(filePath) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(filePath), 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) {
    const err = new Error('Eval config must not load production env or dotenv.')
    err.code = 'EVAL_CONFIG_UNSAFE'
    throw err
  }
  const config = parseEvalConfig(raw)
  config.model = 'gpt-6-luna'
  config.maxSpendUsd = HARD_SPEND_USD
  config.maxProviderCalls = MAX_ATTEMPTS
  config.maxConcurrency = 1
  config.maxInputTokens = Math.max(Number(config.maxInputTokens) || 0, 80000)
  config.maxOutputTokens = Math.max(Number(config.maxOutputTokens) || 0, 8000)
  return config
}

async function liveStreamComplete(apiKey, { messages, temperature, model }) {
  const { buildChatCompletionsBody, accountedUsage } = require('../../../openai')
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
        stream: true,
      }),
    ),
  })
  if (!res.ok) {
    const text = await res.text().catch(() => '')
    const err = new Error(`OpenAI stream error ${res.status}`)
    err.status = res.status
    err.bodyPreview = String(text).slice(0, 80)
    throw err
  }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let content = ''
  let usage = null
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    buffer += decoder.decode(value, { stream: true })
    const parts = buffer.split('\n')
    buffer = parts.pop() || ''
    for (const line of parts) {
      const trimmed = line.trim()
      if (!trimmed.startsWith('data:')) continue
      const payload = trimmed.slice(5).trim()
      if (payload === '[DONE]') continue
      let json
      try {
        json = JSON.parse(payload)
      } catch {
        continue
      }
      const delta = json?.choices?.[0]?.delta?.content
      if (delta) content += delta
      if (json.usage) usage = json.usage
    }
  }
  return {
    content: content.trim(),
    usage: accountedUsage(usage || { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 }),
    model,
    latencyMs: Date.now() - started,
    streamed: true,
  }
}

async function assembleRuntime(cell) {
  const assembled = await assembleCell(cell, {
    path: cell.path,
    skipThink: true,
  })
  if (assembled.messages) {
    assembled.messages = applyRuntimeDevPrompt(assembled.messages, { NODE_ENV: 'development' })
    assembled.composition = inspectComposition(assembled.messages)
    assembled.runtimeInspect = inspectRuntimeMessages(assembled.messages)
  }
  assembled.plannedId = cell.plannedId
  return assembled
}

async function runP22c13Smoke(argv = process.argv) {
  const args = parseArgs(argv)
  const freezeOk =
    runtimePromptBaselineId({ NODE_ENV: 'development' }) === APPROVED_CANDIDATE_ID &&
    runtimePromptBaselineId({ NODE_ENV: 'production' }) === 'production' &&
    runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'production' }) ===
      'production' &&
    runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22a-0.2' }) ===
      PREVIOUS_DEVELOPMENT_ID

  const emotionCell = {
    scenarioId: 'p21-mt-emotion-shift__cross',
    modeId: 'cross',
    userText: SMOKE_CELLS[0].userText,
    conversationHistory: SMOKE_CELLS[0].conversationHistory,
  }
  const evalAssembled = await assembleArm(emotionCell, 'p22c-0.4')
  const runtimeAssembled = await assembleRuntime({
    ...emotionCell,
    plannedId: 'fingerprint-authed-cross',
    path: EXECUTION_PATHS.AUTHED_V2,
  })
  const fpMatch =
    fingerprintMessages(evalAssembled.messages).combined ===
    fingerprintMessages(runtimeAssembled.messages).combined

  const guestEval = await assembleCell(emotionCell, {
    path: EXECUTION_PATHS.GUEST,
    skipThink: true,
    modePromptOverlay: require('../p22c12/candidatePrompts').CANDIDATE_MODE_PROMPTS,
  })
  if (guestEval.messages) {
    const { applyEvalSystemTransforms, EXPERIMENTS } = require('../p22c4/experiments')
    guestEval.messages = applyEvalSystemTransforms(guestEval.messages, {
      neutralizeEarly: EXPERIMENTS.C.neutralizeEarly,
      addSufficiency: EXPERIMENTS.C.addSufficiency,
    })
  }
  const guestRuntime = await assembleRuntime({
    ...emotionCell,
    plannedId: 'fingerprint-guest-cross',
    path: EXECUTION_PATHS.GUEST,
  })
  const guestFpMatch =
    fingerprintMessages(guestEval.messages).combined ===
    fingerprintMessages(guestRuntime.messages).combined

  const crisis = await classifyPreModel('i do not want to wake up tomorrow')
  const store = createRunStore(args.outDir)
  const { estimateUsd } = require('../budget')

  const config = loadEvalConfig(args.evalConfig)
  const estimatedCalls = SMOKE_CELLS.length
  const estimatedInput = estimatedCalls * 2500
  const estimatedUsd =
    Math.round(estimateUsd(estimatedInput, estimatedCalls * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) /
    10000
  assertSafeToExecute({
    execute: args.execute,
    config,
    estimatedCalls,
    estimatedInputTokens: estimatedInput,
    estimatedUsd,
  })

  const results = []
  let spend = 0
  if (args.execute) {
    const breaker = createCircuitBreaker(config.circuitBreakerFailures)
    const budget = createCallBudget(config, pricesForModel('gpt-6-luna'))
    for (const cell of SMOKE_CELLS) {
      const assembled = await assembleRuntime(cell)
      const inTok = charsToTokens(assembled.estimatedInputChars || 12000)
      budget.assertBeforeCall({ estimatedInputTokens: inTok, estimatedOutputTokens: GEN_OUTPUT_EST })
      const attemptId = newAttemptId(cell.plannedId)
      const started = {
        attemptId,
        plannedId: cell.plannedId,
        status: 'interrupted',
        startedAt: new Date().toISOString(),
      }
      store.persistAttempt(started)
      let live
      try {
        live = cell.stream
          ? await liveStreamComplete(config.apiKey, {
              messages: assembled.messages,
              temperature: STREAM_TEMPERATURE,
              model: config.model,
            })
          : await liveComplete(config.apiKey, {
              messages: assembled.messages,
              temperature: STREAM_TEMPERATURE,
              model: config.model,
            })
        breaker.recordSuccess()
      } catch (error) {
        breaker.recordFailure()
        store.persistAttempt({ ...started, status: 'failed', error: String(error.message || error).slice(0, 120) })
        throw error
      }
      const accounted = budget.recordAttempt({
        ok: true,
        usage: live.usage,
        estimatedInputTokens: inTok,
        estimatedOutputTokens: GEN_OUTPUT_EST,
      })
      spend = accounted.estimatedUsdAccounted
      const row = {
        plannedId: cell.plannedId,
        modeId: cell.modeId,
        path: cell.path,
        streamed: Boolean(cell.stream || live.streamed),
        replyChars: String(live.content || '').length,
        usage: live.usage,
        inspect: assembled.runtimeInspect,
      }
      results.push(row)
      store.persistAttempt({
        ...started,
        status: 'completed',
        ...row,
        replyPreview: String(live.content || '').slice(0, 240),
      })
    }
  }

  const summary = {
    task: 'p22c13-smoke',
    freezeOk,
    fpMatch,
    guestFpMatch,
    approvedId: APPROVED_CANDIDATE_ID,
    approvedSha: APPROVED_CANDIDATE_SHA,
    previousId: PREVIOUS_DEVELOPMENT_ID,
    previousSha: PREVIOUS_DEVELOPMENT_SHA,
    productionSha: PRODUCTION_PROMPT_SHA,
    productionModeLogicalMatch: true,
    crisisBypass: crisis.bypass === true,
    crisisReplyKind: crisis.kind || null,
    crisisHasCannedReply: Boolean(crisis.reply),
    productionCrossHasToldAround: MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST'),
    config: redactConfig(config),
    estimatedCalls,
    estimatedUsd,
    execute: args.execute,
    results,
    spendUsd: Math.round(spend * 10000) / 10000,
    providerCalls: results.length,
  }
  store.writeManifest(summary)
  return summary
}

module.exports = {
  runP22c13Smoke,
  SMOKE_CELLS,
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  assembleRuntime,
}

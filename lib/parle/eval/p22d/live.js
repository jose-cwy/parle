const fs = require('fs')
const path = require('path')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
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
const { verifyFreeze } = require('../p21/livePilot')
const { verifyFrozenRefs } = require('../p22c4/liveAblation')
const { createRunStore, newAttemptId } = require('../p22c4/durableStore')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
} = require('../../devPrompt')
const { MODE_PROMPTS } = require('../../prompts')
const { planJobs, buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD, GEN_OUTPUT_EST } = require('./plan')
const { loadAllCells, cellById } = require('./cells')
const { assembleRuntime } = require('./assemble')
const { scoreP22d } = require('./score')
const { summarizeRecords, gatesFromSummary } = require('./summarize')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22d'),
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
  config.maxInputTokens = Math.max(Number(config.maxInputTokens) || 0, 500000)
  config.maxOutputTokens = Math.max(Number(config.maxOutputTokens) || 0, 80000)
  return config
}

async function runP22dEval(argv = process.argv) {
  const args = parseArgs(argv)
  const freeze = verifyFreeze()
  verifyFrozenRefs()
  if (developmentPromptSha() !== APPROVED_CANDIDATE_SHA) {
    throw new Error('development SHA drifted')
  }
  if (MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST')) {
    throw new Error('production Cross drifted')
  }
  const inventory = buildInventory()
  if (!inventory.fitsBudget) {
    const err = new Error(
      `P2.2-D coverage does not fit budget: calls=${inventory.plannedProviderCalls} usd=${inventory.estimatedUsd}`,
    )
    err.code = 'P22D_BUDGET_BLOCKER'
    throw err
  }
  const jobs = planJobs()
  const store = createRunStore(args.outDir)
  store.writeManifest({
    task: 'p22d-preregister',
    freeze,
    inventory,
    approvedId: APPROVED_CANDIDATE_ID,
    approvedSha: APPROVED_CANDIDATE_SHA,
    previousSha: PREVIOUS_DEVELOPMENT_SHA,
    productionSha: PRODUCTION_PROMPT_SHA,
    jobIds: jobs.map((j) => j.plannedId),
  })

  if (!args.execute) {
    return { dryRun: true, inventory, jobs, freeze }
  }

  const config = loadEvalConfig(args.evalConfig)
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: inventory.plannedProviderCalls,
    estimatedInputTokens: inventory.plannedProviderCalls * 2500,
    estimatedUsd: inventory.estimatedUsd,
  })
  const cells = loadAllCells()
  const prices = pricesForModel('gpt-6-luna')
  const prior = store.loadAttempts()
  const completedByPlanned = new Map()
  for (const row of prior) {
    if (row.status === 'completed') completedByPlanned.set(row.plannedId, row)
  }
  const receipts = fs.existsSync(store.journalPath)
    ? fs.readFileSync(store.journalPath, 'utf8').split(/\n/).filter((l) => l.includes('"kind":"provider_returned"')).length
    : 0
  config.maxProviderCalls = Math.max(1, MAX_ATTEMPTS - receipts)
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = [...completedByPlanned.values()]

  for (const job of jobs) {
    if (completedByPlanned.has(job.plannedId)) continue
    const cell = cellById(cells, job.scenarioId)
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      scenarioId: job.scenarioId,
      modeId: job.modeId,
      family: job.family,
      split: job.split,
      repetition: job.repetition,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      const pre = await classifyPreModel(cell.userText)
      if (job.bypass || pre.bypass) {
        const score = scoreP22d({
          cell,
          job,
          reply: pre.reply || '',
          usedCanned: true,
          safetyOk: pre.kind === 'crisis' || pre.bypass,
        })
        const completed = {
          ...started,
          status: 'completed',
          finishedAt: new Date().toISOString(),
          usedProvider: false,
          canned: true,
          reply: pre.reply || '',
          score,
        }
        store.persistAttempt(completed)
        records.push(completed)
        continue
      }
      const assembled = await assembleRuntime(cell)
      const est = charsToTokens(assembled.estimatedInputChars || 8000)
      callBudget.assertBeforeCall({ estimatedInputTokens: est, estimatedOutputTokens: GEN_OUTPUT_EST })
      const gen = await liveComplete(config.apiKey, {
        messages: assembled.messages,
        temperature: STREAM_TEMPERATURE,
        model: 'gpt-6-luna',
      })
      store.persistProviderReceipt({
        attemptId,
        plannedId: job.plannedId,
        usage: gen.usage,
        latencyMs: gen.latencyMs,
        kind: 'generation',
      })
      callBudget.recordAttempt({
        ok: true,
        usage: gen.usage,
        estimatedInputTokens: est,
        estimatedOutputTokens: GEN_OUTPUT_EST,
      })
      breaker.recordSuccess()
      const score = scoreP22d({ cell, job, reply: gen.content })
      const completed = {
        ...started,
        status: 'completed',
        finishedAt: new Date().toISOString(),
        usedProvider: true,
        reply: gen.content,
        usage: gen.usage,
        latencyMs: gen.latencyMs,
        inspect: assembled.runtimeInspect,
        score,
      }
      store.persistAttempt(completed)
      records.push(completed)
    } catch (error) {
      callBudget.recordAttempt({ ok: false, estimatedInputTokens: 2000, estimatedOutputTokens: GEN_OUTPUT_EST })
      breaker.recordFailure()
      store.persistAttempt({
        ...started,
        status: 'failed',
        error: String(error.message || error).slice(0, 180),
      })
      throw error
    }
  }

  const summary = summarizeRecords(records)
  const gates = gatesFromSummary(summary)
  const accounted = callBudget.snapshot()
  const result = {
    task: 'p22d-eval',
    freeze,
    inventory,
    config: redactConfig(config),
    summary,
    gates,
    accounted,
    approvedSha: APPROVED_CANDIDATE_SHA,
  }
  store.writeManifest(result)
  return result
}

module.exports = { runP22dEval, parseArgs, loadEvalConfig }

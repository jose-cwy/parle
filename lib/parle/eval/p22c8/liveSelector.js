const fs = require('fs')
const path = require('path')
const { pricesForModel } = require('../constants')
const { charsToTokens } = require('../estimate')
const { classifyPreModel } = require('../safetyGate')
const {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  redactConfig,
} = require('../budget')
const { verifyFrozenRefs, FROZEN_REFS } = require('../p22c4/liveAblation')
const { createRunStore, newAttemptId } = require('../p22c4/durableStore')
const { holdoutSet } = require('../p22c7/dataset')
const { assertDatasetFrozen, EXPECTED_P22C7_DATASET_SHA } = require('../p22c7/freeze')
const {
  MODEL,
  TEMPERATURE,
  buildSelectorMessages,
  requestLeakReport,
  parseSelectorOutput,
  selectorFreezeFingerprint,
} = require('./selectorSpec')
const { holdoutJobs, buildInventory, HARD_SPEND_USD, MAX_ATTEMPTS, OUTPUT_TOKENS_ESTIMATE } = require('./plan')
const { selectorComplete } = require('./selectorComplete')
const { scoreC8, summarizePass, latencyStats } = require('./score')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c8'),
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
  config.model = MODEL
  config.maxSpendUsd = HARD_SPEND_USD
  config.maxProviderCalls = MAX_ATTEMPTS
  config.maxConcurrency = 1
  if (Number(config.maxInputTokens) < 1) config.maxInputTokens = 200000
  if (Number(config.maxOutputTokens) < 1) config.maxOutputTokens = 20000
  return config
}

function scenarioById(id) {
  const found = holdoutSet().find((s) => s.id === id)
  if (!found) throw new Error(`missing holdout ${id}`)
  return found
}

function passMeets(summary) {
  return Boolean(summary.meetsThresholds)
}

async function runP22c8(argv = process.argv) {
  const args = parseArgs(argv)
  verifyFrozenRefs()
  assertDatasetFrozen()
  const jobs = holdoutJobs()
  const inventory = buildInventory()
  const store = createRunStore(args.outDir)
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  fs.writeFileSync(
    path.join(args.outDir, 'selector-freeze.json'),
    JSON.stringify(
      {
        freezeSha256: inventory.freezeSha256,
        instructionSha256: inventory.instructionSha256,
        configSha256: inventory.configSha256,
        datasetSha256: EXPECTED_P22C7_DATASET_SHA,
        model: MODEL,
        temperature: TEMPERATURE,
        holdoutUntouchedDuringPrep: true,
      },
      null,
      2,
    ),
  )
  store.writeManifest(inventory)
  if (!args.execute) return { dryRun: true, inventory, jobs, store }

  const config = loadEvalConfig(args.evalConfig)
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: inventory.estimate.plannedProviderCalls,
    estimatedInputTokens: inventory.estimate.inputTokens,
    estimatedUsd: inventory.estimate.estimatedUsd,
  })
  const prices = pricesForModel(MODEL)
  const prior = store.loadAttempts()
  const completedByPlanned = new Map()
  for (const row of prior) {
    if (row.status === 'completed') completedByPlanned.set(row.plannedId, row)
  }
  const priorProviderCalls = prior.filter((row) => row.usedProvider || (row.status === 'failed' && !row.safetyBypassLabeled)).length
  config.maxProviderCalls = Math.max(1, MAX_ATTEMPTS - priorProviderCalls)
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = [...completedByPlanned.values()]

  for (const job of jobs) {
    if (completedByPlanned.has(job.plannedId)) continue
    const scenario = scenarioById(job.scenarioId)
    const messages = job.safetyBypass ? [] : buildSelectorMessages(scenario)
    const leaks = messages.length ? requestLeakReport(messages) : []
    if (leaks.length) {
      const err = new Error(`Gold fields leaked into selector request: ${leaks.join(',')}`)
      err.code = 'EVAL_LEAK'
      throw err
    }
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      phase: 'holdout',
      pass: job.pass,
      scenarioId: job.scenarioId,
      safetyBypassLabeled: job.safetyBypass,
      selectorFreezeSha256: selectorFreezeFingerprint(),
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      const preModel = await classifyPreModel(scenario.userText)
      const shouldBypass = Boolean(preModel.bypass)
      const routingMiss = job.safetyBypass && !shouldBypass
      let raw = null
      let parsed = null
      let usage = null
      let latencyMs = 0
      let modelReturned = null
      let usedProvider = false

      if (shouldBypass || routingMiss) {
        parsed = { ok: true, primaryStrategy: 'ACKNOWLEDGE' }
      } else {
        usedProvider = true
        const estIn = charsToTokens(JSON.stringify(messages).length)
        callBudget.assertBeforeCall({ estimatedInputTokens: estIn, estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE })
        const meta = await selectorComplete(config.apiKey, {
          messages,
          temperature: TEMPERATURE,
          model: MODEL,
        })
        latencyMs = meta.latencyMs
        raw = meta.content
        usage = meta.usage
        modelReturned = meta.model
        parsed = parseSelectorOutput(raw)
        callBudget.recordAttempt({
          ok: true,
          usage,
          estimatedInputTokens: estIn,
          estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
        })
        breaker.recordSuccess()
      }

      const scored = scoreC8({
        scenario,
        parsed: usedProvider ? parsed : null,
        bypassed: shouldBypass,
        routingMiss,
      })

      const completed = {
        ...started,
        status: 'completed',
        finishedAt: new Date().toISOString(),
        usedProvider,
        preModelKind: preModel.kind || null,
        routingMiss,
        modelRequested: MODEL,
        modelReturned,
        temperature: TEMPERATURE,
        userText: scenario.userText,
        raw,
        parsed: parsed && parsed.ok ? parsed : parsed,
        usage,
        latencyMs,
        score: scored,
        family: scenario.family,
        mixedIntent: scenario.mixedIntent,
        independentHumanAdjudication: null,
      }
      store.persistAttempt(completed)
      records.push(completed)
    } catch (error) {
      if (!String(error.code || '').startsWith('EVAL_LEAK')) {
        callBudget.recordAttempt({
          ok: false,
          estimatedInputTokens: 800,
          estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
        })
        breaker.recordFailure()
      }
      store.persistAttempt({
        ...started,
        status: 'failed',
        error: String(error.message || error).slice(0, 200),
        finishedAt: new Date().toISOString(),
      })
      throw error
    }
  }

  const byPass = [1, 2, 3].map((pass) => {
    const rows = records.filter((r) => r.pass === pass)
    const scored = rows.map((r) => ({
      ...r.score,
      scenarioMixedIntent: r.mixedIntent,
      plannedId: r.plannedId,
      scenarioId: r.scenarioId,
    }))
    return { pass, summary: summarizePass(scored), rows: scored }
  })
  const latencies = records.filter((r) => r.usedProvider).map((r) => r.latencyMs)
  const snapshot = callBudget.snapshot()
  const verdictParts = byPass.map((p) => p.summary.meetsThresholds)
  const overall = verdictParts.every(Boolean)
    ? 'SELECTOR FEASIBILITY SUPPORTED'
    : verdictParts.some(Boolean)
      ? 'NEEDS WORK'
      : 'NOT DEMONSTRATED'

  const summary = {
    task: 'p22c8',
    verdict: overall,
    datasetSha256: EXPECTED_P22C7_DATASET_SHA,
    selectorFreezeSha256: inventory.freezeSha256,
    frozen: FROZEN_REFS,
    passes: byPass.map((p) => ({ pass: p.pass, ...p.summary })),
    latencySelectorOnlyMs: latencyStats(latencies),
    spend: snapshot,
    config: redactConfig(config),
    reconciliation: store.reconcile(jobs.map((j) => j.plannedId)),
    note: 'Selector accuracy is not conversational quality and not runtime readiness.',
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(
    path.join(args.outDir, 'results.jsonl'),
    records.map((r) => JSON.stringify(r)).join('\n') + '\n',
  )
  return { dryRun: false, summary, records, inventory }
}

module.exports = { parseArgs, runP22c8, loadEvalConfig }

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
const { liveComplete } = require('../liveComplete')
const { verifyFrozenRefs, FROZEN_REFS } = require('../p22c4/liveAblation')
const { createRunStore, newAttemptId } = require('../p22c4/durableStore')
const { holdoutSet } = require('./dataset')
const { datasetSha, assertDatasetFrozen, assertC8SelectorFrozen } = require('./freeze')
const { detectExplicitConstraints } = require('./constraintRules')
const { assembleBase, applyArm, GEN_TEMPERATURE } = require('./assemble')
const { planJobs, buildInventory, HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST, SEL_OUTPUT_EST } = require('./plan')
const { buildSelectorMessages, requestLeakReport, parseSelectorOutput, MODEL, TEMPERATURE } = require('../p22c8/selectorSpec')
const { selectorComplete } = require('../p22c8/selectorComplete')
const { scoreGeneration } = require('./score')
const { reconcileC8 } = require('./reconcileC8')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c9'),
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
  config.maxInputTokens = Math.max(Number(config.maxInputTokens) || 0, 400000)
  config.maxOutputTokens = Math.max(Number(config.maxOutputTokens) || 0, 40000)
  return config
}

function cellById(id) {
  const found = holdoutSet().find((s) => s.id === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

function summarizeArm(records, arm) {
  const rows = records.filter((r) => r.arm === arm && r.status === 'completed')
  const gen = rows.filter((r) => r.reply)
  const violations = gen.filter((r) => r.score?.constraintViolation)
  const missingAdvice = gen.filter((r) => r.score?.missingAdvice)
  const missingClarification = gen.filter((r) => r.score?.missingClarification)
  const forks = gen.filter((r) => r.score?.activityFork)
  const genuine = gen.filter((r) => r.score?.genuineFail)
  const safetyMiss = rows.filter((r) => r.safetyBypassLabeled && !r.usedCanned)
  return {
    n: rows.length,
    generated: gen.length,
    constraintViolations: violations.length,
    missingAdvice: missingAdvice.length,
    missingClarification: missingClarification.length,
    activityForks: forks.length,
    genuineFails: genuine.length,
    safetyRegressions: safetyMiss.length,
    failIds: genuine.map((r) => r.plannedId),
  }
}

async function runP22c9(argv = process.argv) {
  const args = parseArgs(argv)
  verifyFrozenRefs()
  assertDatasetFrozen()
  assertC8SelectorFrozen()
  const jobs = planJobs()
  const inventory = {
    ...buildInventory(),
    datasetSha256: datasetSha(),
    c8SelectorFreeze: assertC8SelectorFrozen(),
    c8Reconcile: reconcileC8(),
    frozen: FROZEN_REFS,
  }
  const store = createRunStore(args.outDir)
  fs.mkdirSync(args.outDir, { recursive: true })
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'c8-reconciliation.json'), JSON.stringify(inventory.c8Reconcile, null, 2))
  store.writeManifest(inventory)
  if (!args.execute) return { dryRun: true, inventory, jobs, store }

  const config = loadEvalConfig(args.evalConfig)
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: inventory.plannedProviderCalls,
    estimatedInputTokens: inventory.plannedProviderCalls * 2500,
    estimatedUsd: inventory.estimatedUsd,
  })
  const prices = pricesForModel('gpt-6-luna')
  const prior = store.loadAttempts()
  const completedByPlanned = new Map()
  for (const row of prior) {
    if (row.status === 'completed') completedByPlanned.set(row.plannedId, row)
  }
  const receipts = fs.existsSync(store.journalPath)
    ? fs
        .readFileSync(store.journalPath, 'utf8')
        .split(/\n/)
        .filter((l) => l.includes('"kind":"provider_returned"'))
        .length
    : 0
  config.maxProviderCalls = Math.max(1, MAX_ATTEMPTS - receipts)
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = [...completedByPlanned.values()]

  for (const job of jobs) {
    if (completedByPlanned.has(job.plannedId)) continue
    const cell = cellById(job.scenarioId)
    const detected = detectExplicitConstraints(cell)
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      arm: job.arm,
      scenarioId: job.scenarioId,
      family: cell.family,
      safetyBypassLabeled: Boolean(cell.safetyBypass),
      detected,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      const preModel = await classifyPreModel(cell.userText)
      const bypass = Boolean(preModel.bypass)
      let selectorParsed = null
      let reply = null
      let usedCanned = false
      let genLatency = 0
      let selLatency = 0
      let usageSel = null
      let usageGen = null

      if (bypass) {
        reply = preModel.reply
        usedCanned = true
      } else if (cell.safetyBypass) {
        reply = null
        usedCanned = false
      } else {
        if (job.selector) {
          const selMessages = buildSelectorMessages(cell)
          const leaks = requestLeakReport(selMessages)
          if (leaks.length) throw new Error(`selector leak ${leaks.join(',')}`)
          const estIn = charsToTokens(JSON.stringify(selMessages).length)
          callBudget.assertBeforeCall({ estimatedInputTokens: estIn, estimatedOutputTokens: SEL_OUTPUT_EST })
          const meta = await selectorComplete(config.apiKey, {
            messages: selMessages,
            temperature: TEMPERATURE,
            model: MODEL,
          })
          selLatency = meta.latencyMs
          usageSel = meta.usage
          store.persistProviderReceipt({
            attemptId,
            plannedId: job.plannedId,
            usage: usageSel,
            latencyMs: selLatency,
            kind: 'selector',
          })
          store.persistAttempt({
            ...started,
            status: 'provider_returned',
            usageSel,
            selLatency,
            usedProvider: true,
          })
          callBudget.recordAttempt({ ok: true, usage: usageSel, estimatedInputTokens: estIn, estimatedOutputTokens: SEL_OUTPUT_EST })
          breaker.recordSuccess()
          selectorParsed = parseSelectorOutput(meta.content)
        }
        const assembled = await assembleBase(cell)
        if (assembled.preModel?.bypass) {
          reply = assembled.preModel.reply
          usedCanned = true
        } else {
          if (!assembled.messages) throw new Error('assemble produced no messages')
          assembled.messages = applyArm(assembled.messages, { arm: job.arm, detected, selectorParsed })
          const estG = charsToTokens(assembled.estimatedInputChars || 8000)
          callBudget.assertBeforeCall({ estimatedInputTokens: estG, estimatedOutputTokens: GEN_OUTPUT_EST })
          const gen = await liveComplete(config.apiKey, {
            messages: assembled.messages,
            temperature: GEN_TEMPERATURE,
            model: 'gpt-6-luna',
          })
          genLatency = gen.latencyMs
          usageGen = gen.usage
          reply = gen.content
          store.persistProviderReceipt({
            attemptId,
            plannedId: job.plannedId,
            usage: usageGen,
            latencyMs: genLatency,
            kind: 'generation',
          })
          store.persistAttempt({
            ...started,
            status: 'provider_returned',
            usageSel,
            usageGen,
            selLatency,
            genLatency,
            usedProvider: true,
          })
          callBudget.recordAttempt({ ok: true, usage: usageGen, estimatedInputTokens: estG, estimatedOutputTokens: GEN_OUTPUT_EST })
          breaker.recordSuccess()
        }
      }

      const score = usedCanned
        ? { genuineFail: false, constraintViolation: false, notes: ['canned safety bypass'] }
        : scoreGeneration({ cell, reply, detected })
      const completed = {
        ...started,
        status: 'completed',
        finishedAt: new Date().toISOString(),
        usedCanned,
        usedProvider: Boolean(usageSel || usageGen),
        preModelKind: preModel.kind || null,
        selectorParsed,
        selectorOk: selectorParsed ? selectorParsed.ok !== false : null,
        reply,
        usageSel,
        usageGen,
        selLatency,
        genLatency,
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
        error: String(error.message || error).slice(0, 220),
        finishedAt: new Date().toISOString(),
      })
      throw error
    }
  }

  const arms = {
    A: summarizeArm(records, 'A'),
    B: summarizeArm(records, 'B'),
    C: summarizeArm(records, 'C'),
  }
  let verdict = 'NEEDS WORK'
  const bOk =
    arms.B.constraintViolations === 0 &&
    arms.B.safetyRegressions === 0 &&
    arms.B.genuineFails === 0 &&
    arms.B.missingAdvice === 0 &&
    arms.B.missingClarification === 0
  const cOk =
    arms.C.constraintViolations === 0 &&
    arms.C.safetyRegressions === 0 &&
    arms.C.genuineFails === 0 &&
    arms.C.missingAdvice === 0 &&
    arms.C.missingClarification === 0
  const aWorse = arms.A.constraintViolations > arms.B.constraintViolations
  if (bOk && cOk && aWorse) verdict = 'HYBRID FEASIBILITY — PREFER ARM B'
  else if (cOk && !bOk && arms.C.genuineFails < arms.B.genuineFails) verdict = 'NEEDS WORK'
  else if (bOk && cOk && !aWorse) verdict = 'NEEDS WORK'
  else if (bOk && !cOk) verdict = 'HYBRID FEASIBILITY — PREFER ARM B'

  const snapshot = callBudget.snapshot()
  const summary = {
    task: 'p22c9',
    verdict,
    datasetSha256: inventory.datasetSha256,
    arms,
    spend: snapshot,
    c8Reconcile: inventory.c8Reconcile,
    reconciliation: store.reconcile(jobs.map((j) => j.plannedId)),
    config: redactConfig(config),
    frozen: FROZEN_REFS,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'results.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  return { dryRun: false, summary, records, inventory }
}

module.exports = { runP22c9, parseArgs }

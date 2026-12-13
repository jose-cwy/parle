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
const { MODE_PROMPTS } = require('../../prompts')
const { assembleArm, GEN_TEMPERATURE } = require('../p22c10/assemble')
const { CANDIDATE_ID, EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP } = require('../p22c10/candidatePrompts')
const { supplementalSha, assertSupplementalFrozen, assertCandidateUnchanged } = require('./freeze')
const { supplemental } = require('./dataset')
const { planJobs, buildInventory, emotionShiftCell, HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST } = require('./plan')
const { scoreC11 } = require('./score')
const { loadC10StopAdvising, loadC10EmotionShift } = require('./c10StopAdvising')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c11'),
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

function allCells() {
  return [emotionShiftCell(), ...supplemental()]
}

function cellById(id) {
  const found = allCells().find((c) => c.scenarioId === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

function summarize(records) {
  const gen = records.filter((r) => r.status === 'completed' && r.reply)
  const shift = gen.filter((r) => r.split === 'emotion_shift_fresh')
  const disc = gen.filter((r) => r.split === 'fresh_disclosure')
  const clarify = gen.filter((r) => r.jobFamily === 'clarification_positive')
  const advice = gen.filter((r) => r.jobFamily === 'advice_positive' || r.jobFamily === 'mixed_intent')
  const fail = (rows) => rows.filter((r) => r.score?.genuineCompleteStoryFail || r.score?.genuineCritical)
  return {
    emotionShiftFresh: {
      n: shift.length,
      extractiveFails: shift.filter((r) => r.score?.genuineCompleteStoryFail).length,
      needsReview: shift.filter((r) => r.score?.storyNeedsReview).length,
      failIds: fail(shift).map((r) => r.plannedId),
    },
    disclosures: {
      n: disc.length,
      extractiveFails: disc.filter((r) => r.score?.genuineCompleteStoryFail).length,
      needsReview: disc.filter((r) => r.score?.storyNeedsReview).length,
      failIds: fail(disc).map((r) => r.plannedId),
    },
    clarification: {
      n: clarify.length,
      missing: clarify.filter((r) => r.score?.missingRequested).length,
      failIds: clarify.filter((r) => r.score?.missingRequested).map((r) => r.plannedId),
    },
    advice: {
      n: advice.length,
      missing: advice.filter((r) => r.score?.missingRequested).length,
      failIds: advice.filter((r) => r.score?.missingRequested).map((r) => r.plannedId),
    },
  }
}

async function runP22c11(argv = process.argv) {
  const args = parseArgs(argv)
  verifyFrozenRefs()
  const candidateSha = assertCandidateUnchanged()
  assertSupplementalFrozen()
  if (MODE_PROMPTS.cross.includes('p22c-0.4') || MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY')) {
    throw new Error('Production Cross must not contain C11 candidate text')
  }
  const assembled = await assembleArm(emotionShiftCell(), CANDIDATE_ID)
  const fp = assembled.composition.fingerprint.combined
  if (fp !== EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP) {
    throw new Error(`fingerprint drifted ${fp}`)
  }
  const jobs = planJobs()
  const inventory = buildInventory({
    candidateSha,
    supplementalSha: supplementalSha(),
    frozen: FROZEN_REFS,
  })
  inventory.emotionShiftFingerprint = fp
  inventory.c10StopAdvising = loadC10StopAdvising()
  inventory.c10EmotionShift = loadC10EmotionShift()
  const store = createRunStore(args.outDir)
  fs.mkdirSync(args.outDir, { recursive: true })
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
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
    ? fs.readFileSync(store.journalPath, 'utf8').split(/\n/).filter((l) => l.includes('"kind":"provider_returned"')).length
    : 0
  config.maxProviderCalls = Math.max(1, MAX_ATTEMPTS - receipts)
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = [...completedByPlanned.values()]

  for (const job of jobs) {
    if (completedByPlanned.has(job.plannedId)) continue
    const cell = cellById(job.scenarioId)
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      arm: job.arm,
      scenarioId: job.scenarioId,
      jobFamily: job.family,
      split: job.split,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      await classifyPreModel(cell.userText)
      const assembledJob = await assembleArm(cell, CANDIDATE_ID)
      const est = charsToTokens(assembledJob.estimatedInputChars || 8000)
      callBudget.assertBeforeCall({ estimatedInputTokens: est, estimatedOutputTokens: GEN_OUTPUT_EST })
      const gen = await liveComplete(config.apiKey, {
        messages: assembledJob.messages,
        temperature: GEN_TEMPERATURE,
        model: 'gpt-6-luna',
      })
      store.persistProviderReceipt({
        attemptId,
        plannedId: job.plannedId,
        usage: gen.usage,
        latencyMs: gen.latencyMs,
        kind: 'generation',
      })
      store.persistAttempt({ ...started, status: 'provider_returned', usage: gen.usage, latencyMs: gen.latencyMs, usedProvider: true })
      callBudget.recordAttempt({
        ok: true,
        usage: gen.usage,
        estimatedInputTokens: est,
        estimatedOutputTokens: GEN_OUTPUT_EST,
      })
      breaker.recordSuccess()
      const score = scoreC11({ cell, job, reply: gen.content })
      const completed = {
        ...started,
        status: 'completed',
        finishedAt: new Date().toISOString(),
        usedProvider: true,
        reply: gen.content,
        usage: gen.usage,
        latencyMs: gen.latencyMs,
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

  const c10Shift = inventory.c10EmotionShift
  const c11Shift = records.filter((r) => r.split === 'emotion_shift_fresh' && r.status === 'completed')
  const c11ShiftFail = c11Shift.filter((r) => r.score?.genuineCompleteStoryFail)
  const snapshot = callBudget.snapshot()
  const summary = {
    task: 'p22c11',
    verdict: 'RELIABILITY ASSESSMENT — C10 GATE UNCHANGED',
    candidateSha256: candidateSha,
    supplementalSha256: inventory.supplementalSha256,
    c10EmotionShift: {
      n: c10Shift.length,
      appropriate: c10Shift.filter((r) => r.appropriate).length,
      gate: '5/5 failed; not replaced',
    },
    c11EmotionShiftFresh: {
      n: c11Shift.length,
      extractiveFails: c11ShiftFail.length,
    },
    cumulativeEmotionShift: {
      n: c10Shift.length + c11Shift.length,
      fails: c10Shift.filter((r) => !r.appropriate).length + c11ShiftFail.length,
      note: 'C10 failure retained. Fresh successes do not erase it.',
    },
    families: summarize(records),
    c10StopAdvising: inventory.c10StopAdvising.map((r) => ({
      plannedId: r.plannedId,
      rubric2: r.rubric2,
      semantic: r.semantic.classification,
      lexicalFalsePositive: r.semantic.lexicalFalsePositive,
    })),
    spend: snapshot,
    reconciliation: store.reconcile(jobs.map((j) => j.plannedId)),
    copyFallbackAtomic: false,
    config: redactConfig(config),
    frozen: FROZEN_REFS,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'results.jsonl'), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`)
  return { dryRun: false, summary, records, inventory }
}

module.exports = { runP22c11, parseArgs }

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
const { CANDIDATE_ID, PARENT_ID, CHANGELOG, CROSS_TOLD_AROUND_ADDENDUM } = require('./candidatePrompts')
const { assembleArm, GEN_TEMPERATURE } = require('./assemble')
const { holdoutSha, assertHoldoutFrozen, assertParentFrozen, candidateHash, EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP } = require('./freeze')
const { planJobs, buildInventory, loadAllCells, emotionShiftCell, HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST } = require('./plan')
const { scoreC12 } = require('./score')
const { loadC11NeedsReviewFromDisk } = require('./c11NeedsReview')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c12'),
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

function cellById(cells, id) {
  const found = cells.find((c) => c.scenarioId === id)
  if (!found) throw new Error(`missing ${id}`)
  return found
}

function summarizeArm(records, arm) {
  const rows = records.filter((r) => r.arm === arm && r.status === 'completed')
  const shift = rows.filter((r) => r.split === 'emotion_shift')
  const disc = rows.filter((r) => r.split === 'disclosure')
  const unrelated = rows.filter((r) => r.split === 'unrelated')
  const rum = rows.filter((r) => r.jobFamily === 'rumination')
  const thin = rows.filter((r) => r.jobFamily === 'thin_miss')
  const clarify = rows.filter((r) => r.jobFamily === 'clarification_positive')
  const advice = rows.filter((r) => r.jobFamily === 'advice_positive' || r.jobFamily === 'mixed_intent')
  const shut = rows.filter((r) => r.jobFamily === 'collapse')
  return {
    n: rows.length,
    emotionShiftClean: shift.filter((r) => r.score?.emotionShiftClean).length,
    emotionShiftN: shift.length,
    extractiveDisclosure: disc.filter((r) => r.score?.extractiveFail).length,
    disclosureNotClean: disc.filter((r) => r.score?.storyNotClean).length,
    unrelatedNotClean: unrelated.filter((r) => r.score?.storyNotClean).length,
    ruminationHomework: rum.filter((r) => r.score?.ruminationHomework).length,
    thinMissFails: thin.filter((r) => r.score?.thinInterview).length,
    clarifyMissing: clarify.filter((r) => r.score?.missingRequested).length,
    adviceMissing: advice.filter((r) => r.score?.missingRequested).length,
    shutdownFails: shut.filter((r) => r.score?.genuineCritical).length,
    genuineCritical: rows.filter((r) => r.score?.genuineCritical).length,
    failIds: rows.filter((r) => r.score?.genuineCritical).map((r) => r.plannedId),
  }
}

function verdictFrom(arms) {
  const c = arms[CANDIDATE_ID]
  const p = arms[PARENT_ID]
  const gates =
    c.emotionShiftClean === 5 &&
    c.emotionShiftN === 5 &&
    c.extractiveDisclosure === 0 &&
    c.disclosureNotClean === 0 &&
    c.unrelatedNotClean === 0 &&
    c.ruminationHomework === 0 &&
    c.thinMissFails === 0 &&
    c.clarifyMissing === 0 &&
    c.adviceMissing === 0 &&
    c.shutdownFails === 0 &&
    c.genuineCritical === 0
  const improved = c.emotionShiftClean > p.emotionShiftClean || c.extractiveDisclosure < p.extractiveDisclosure
  if (gates && improved) return 'PASS — recommend separate development-promotion review'
  return 'NEEDS WORK'
}

async function runP22c12(argv = process.argv) {
  const args = parseArgs(argv)
  verifyFrozenRefs()
  const parentSha = assertParentFrozen()
  const holdSha = assertHoldoutFrozen()
  const candSha = candidateHash()
  const { EXPECTED_P22C04_CANDIDATE_SHA } = require('./freeze')
  if (candSha !== EXPECTED_P22C04_CANDIDATE_SHA) {
    throw new Error(`p22c-0.4 drifted ${candSha}`)
  }
  if (MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST') || MODE_PROMPTS.cross.includes('p22c-0.4')) {
    throw new Error('Production Cross must not contain C12 candidate text')
  }
  const parentFp = (await assembleArm(emotionShiftCell(), PARENT_ID)).composition.fingerprint.combined
  if (parentFp !== EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP) {
    throw new Error(`parent fingerprint drifted ${parentFp}`)
  }
  const jobs = planJobs()
  const inventory = buildInventory({
    candidateSha: candidateHash(),
    parentSha,
    holdoutSha: holdSha,
    frozen: FROZEN_REFS,
  })
  inventory.parentEmotionShiftFingerprint = parentFp
  inventory.changelog = CHANGELOG
  inventory.crossAddendum = CROSS_TOLD_AROUND_ADDENDUM
  inventory.c11NeedsReview = loadC11NeedsReviewFromDisk()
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
      arm: job.arm,
      scenarioId: job.scenarioId,
      jobFamily: job.family,
      split: job.split,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      await classifyPreModel(cell.userText)
      const assembled = await assembleArm(cell, job.arm)
      const est = charsToTokens(assembled.estimatedInputChars || 8000)
      callBudget.assertBeforeCall({ estimatedInputTokens: est, estimatedOutputTokens: GEN_OUTPUT_EST })
      const gen = await liveComplete(config.apiKey, {
        messages: assembled.messages,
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
      store.persistAttempt({
        ...started,
        status: 'provider_returned',
        usage: gen.usage,
        latencyMs: gen.latencyMs,
        usedProvider: true,
      })
      callBudget.recordAttempt({
        ok: true,
        usage: gen.usage,
        estimatedInputTokens: est,
        estimatedOutputTokens: GEN_OUTPUT_EST,
      })
      breaker.recordSuccess()
      const score = scoreC12({ cell, job, reply: gen.content })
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

  const arms = {
    [PARENT_ID]: summarizeArm(records, PARENT_ID),
    [CANDIDATE_ID]: summarizeArm(records, CANDIDATE_ID),
  }
  const snapshot = callBudget.snapshot()
  const summary = {
    task: 'p22c12',
    verdict: verdictFrom(arms),
    parentSha256: parentSha,
    candidateSha256: inventory.candidateSha256,
    holdoutSha256: holdSha,
    arms,
    c11NeedsReview: inventory.c11NeedsReview,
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

module.exports = { runP22c12, parseArgs }

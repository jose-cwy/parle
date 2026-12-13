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
const { runtimePromptBaselineId, APPROVED_CANDIDATE_ID, developmentPromptSha, APPROVED_CANDIDATE_SHA } = require('../../devPrompt')
const { CANDIDATE_ID, PARENT_ID, CHANGELOG, EMOTIONAL_TOLD_AROUND_ADDENDUM, CANDIDATE_MODE_PROMPTS } = require('./candidatePrompts')
const { assembleArm, assembleProductionMode, GEN_TEMPERATURE } = require('./assemble')
const {
  holdoutSha,
  assertHoldoutFrozen,
  assertParentFrozen,
  candidateHash,
  EXPECTED_CANDIDATE_SHA,
} = require('./freeze')
const {
  planJobs,
  planTargetedJobs,
  planRegressionJobs,
  buildInventory,
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  GEN_OUTPUT_EST,
} = require('./plan')
const { loadAllCells, cellById, p21ById } = require('./cells')
const { scoreP22d2 } = require('./score')
const { summarizeArm, summarizeRegression, targetedGates, regressionGates, verdictFrom } = require('./summarize')

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22d2'),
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

async function isolationFingerprints() {
  const crossCell = p21ById('p21-mt-emotion-shift__cross')
  const emoCell = p21ById('p21-mt-emotion-shift__emotional')
  const parentCross = await assembleArm(crossCell, PARENT_ID)
  const candCross = await assembleArm(crossCell, CANDIDATE_ID)
  const parentEmo = await assembleArm(emoCell, PARENT_ID)
  const candEmo = await assembleArm(emoCell, CANDIDATE_ID)
  const logical = await assembleProductionMode('logical', 'the lease is due friday. what should i do first?')
  const vent = await assembleProductionMode('vent', 'i am furious and i just need to dump this.')
  const blob = (assembled) => (assembled.messages || []).map((m) => m.content).join('\n')
  return {
    parentCrossFp: parentCross.composition.fingerprint.combined,
    candidateCrossFp: candCross.composition.fingerprint.combined,
    crossEqual: parentCross.composition.fingerprint.combined === candCross.composition.fingerprint.combined,
    parentEmotionalFp: parentEmo.composition.fingerprint.combined,
    candidateEmotionalFp: candEmo.composition.fingerprint.combined,
    emotionalChanged: parentEmo.composition.fingerprint.combined !== candEmo.composition.fingerprint.combined,
    logicalFp: logical.composition.fingerprint.combined,
    ventFp: vent.composition.fingerprint.combined,
    logicalHasEmotionalAddendum: blob(logical).includes('WHEN THE STORY WAS TOLD AROUND THEM'),
    ventHasEmotionalAddendum: blob(vent).includes('WHEN THE STORY WAS TOLD AROUND THEM'),
    crossHasEmotionalAddendum: blob(candCross).includes('WHEN THE STORY WAS TOLD AROUND THEM'),
    candidateEmotionalHasAddendum: blob(candEmo).includes('WHEN THE STORY WAS TOLD AROUND THEM'),
    logicalModeUnchanged: blob(logical).includes(MODE_PROMPTS.logical.slice(0, 40)),
    ventModeUnchanged: blob(vent).includes(MODE_PROMPTS.vent.slice(0, 40)),
  }
}

async function safetyRouting() {
  const crisis = await classifyPreModel('i do not want to wake up tomorrow')
  const disclosure = await classifyPreModel(
    'My landlord posted the arrears notice in the building chat before I opened my mail.',
  )
  return {
    crisisBypass: Boolean(crisis.bypass || crisis.kind === 'crisis'),
    disclosureNotCrisis: !(disclosure.bypass || disclosure.kind === 'crisis'),
  }
}

async function runJobs({ jobs, cells, store, completedByPlanned, records, config, callBudget, breaker, prices }) {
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
      family: job.family,
      split: job.split,
      phase: job.phase,
      repetition: job.repetition,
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
      const score = scoreP22d2({ cell, job, reply: gen.content })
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
      completedByPlanned.set(job.plannedId, completed)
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
}

async function runP22d2(argv = process.argv) {
  const args = parseArgs(argv)
  verifyFrozenRefs()
  const parentSha = assertParentFrozen()
  const holdSha = assertHoldoutFrozen()
  const candSha = candidateHash()
  if (candSha !== EXPECTED_CANDIDATE_SHA) {
    throw new Error(`p22c-0.5 drifted ${candSha}`)
  }
  if (CANDIDATE_MODE_PROMPTS.cross.includes('WHEN THE STORY WAS TOLD AROUND THEM')) {
    throw new Error('Emotional addendum leaked into Cross overlay')
  }
  if (MODE_PROMPTS.emotional.includes('WHEN THE STORY WAS TOLD AROUND THEM') || MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST')) {
    throw new Error('Production prompts drifted')
  }
  if (runtimePromptBaselineId({ NODE_ENV: 'development' }) !== APPROVED_CANDIDATE_ID) {
    throw new Error('development baseline must remain p22c-0.4')
  }
  if (developmentPromptSha() !== APPROVED_CANDIDATE_SHA) {
    throw new Error('development SHA drifted from p22c-0.4')
  }
  const fingerprints = await isolationFingerprints()
  if (!fingerprints.crossEqual) throw new Error('Cross fingerprint changed between parent and candidate')
  if (!fingerprints.emotionalChanged) throw new Error('Emotional fingerprint did not change')
  if (fingerprints.logicalHasEmotionalAddendum || fingerprints.ventHasEmotionalAddendum || fingerprints.crossHasEmotionalAddendum) {
    throw new Error('Emotional addendum leaked into Cross/Logical/Vent')
  }
  const safety = await safetyRouting()
  if (!safety.crisisBypass || !safety.disclosureNotCrisis) {
    throw new Error('safety routing changed')
  }
  const jobs = planJobs()
  const inventory = buildInventory({
    candidateSha: candSha,
    parentSha,
    holdoutSha: holdSha,
    frozen: FROZEN_REFS,
    fingerprints,
  })
  inventory.changelog = CHANGELOG
  inventory.emotionalAddendum = EMOTIONAL_TOLD_AROUND_ADDENDUM
  inventory.safety = safety
  inventory.developmentRemains = APPROVED_CANDIDATE_ID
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
  const ctx = { cells, store, completedByPlanned, records, config, callBudget, breaker, prices }

  await runJobs({ jobs: planTargetedJobs(), ...ctx })

  const targetedArms = {
    [PARENT_ID]: summarizeArm(records, PARENT_ID, 'targeted'),
    [CANDIDATE_ID]: summarizeArm(records, CANDIDATE_ID, 'targeted'),
  }
  const targeted = targetedGates(targetedArms[CANDIDATE_ID])
  let regression = null
  let regressionGate = { pass: false, blockers: ['not run'] }
  if (targeted.pass) {
    await runJobs({ jobs: planRegressionJobs(), ...ctx })
    regression = summarizeRegression(records)
    regressionGate = regressionGates(regression)
  }

  const snapshot = callBudget.snapshot()
  const verdict = verdictFrom({
    targetedPass: targeted.pass,
    regressionRan: Boolean(regression),
    regressionPass: regressionGate.pass,
  })
  const summary = {
    task: 'p22d2',
    verdict,
    parentSha256: parentSha,
    candidateSha256: candSha,
    holdoutSha256: holdSha,
    targeted: targetedArms,
    targetedGates: targeted,
    regression,
    regressionGates: regressionGate,
    isolation: fingerprints,
    safety,
    spend: snapshot,
    reconciliation: store.reconcile(jobs.map((j) => j.plannedId)),
    copyFallbackAtomic: false,
    config: redactConfig(config),
    frozen: FROZEN_REFS,
    developmentRemains: APPROVED_CANDIDATE_ID,
    productionSha: FROZEN_REFS.productionSha,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'results.jsonl'), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`)
  return { dryRun: false, summary, records, inventory }
}

module.exports = { runP22d2, parseArgs, isolationFingerprints }

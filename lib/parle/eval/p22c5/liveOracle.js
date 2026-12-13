const fs = require('fs')
const path = require('path')
const { STREAM_TEMPERATURE, pricesForModel, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { charsToTokens } = require('../estimate')
const { evaluateSafety } = require('../safetyGate')
const {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  estimateUsd,
  redactConfig,
} = require('../budget')
const { liveComplete } = require('../liveComplete')
const { CANDIDATE_MODE_PROMPTS } = require('../p22c3/candidatePrompts')
const { EXPERIMENTS, applyEvalSystemTransforms, inspectComposition } = require('../p22c4/experiments')
const { verifyFrozenRefs, FROZEN_REFS } = require('../p22c4/liveAblation')
const { createRunStore, newAttemptId } = require('../p22c4/durableStore')
const { insertStrategySystemMessage, strategyBlockPresent, STRATEGY_BLOCK_TITLE } = require('./strategySpec')
const { planJobs, loadCell } = require('./scenarios')
const { agentAdjudicate } = require('./adjudicate')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 45
const OUTPUT_TOKENS_ESTIMATE = 220
const C4_ARM_C_EMOTION_SHIFT_FP = 'ce7bbc499a28eddb6e9be9f1032dfc948b516a0aa4f1778fb0d96445f0ae29ea'

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c5'),
    model: 'gpt-6-luna',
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
  if (Number(config.maxInputTokens) < 1) config.maxInputTokens = 200000
  if (Number(config.maxOutputTokens) < 12000) config.maxOutputTokens = 12000
  return config
}

async function assembleFor(job) {
  const cell = loadCell(job.scenarioId)
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: cell.modeId === 'logical' || cell.modeId === 'vent' ? null : CANDIDATE_MODE_PROMPTS,
  })
  assembled.messages = applyEvalSystemTransforms(assembled.messages, {
    neutralizeEarly: EXPERIMENTS.C.neutralizeEarly,
    addSufficiency: EXPERIMENTS.C.addSufficiency,
  })
  if (job.arm === 'S') {
    assembled.messages = insertStrategySystemMessage(assembled.messages, job.oracle)
  }
  assembled.composition = inspectComposition(assembled.messages)
  assembled.composition.hasStrategyBlock = strategyBlockPresent(assembled.messages)
  assembled.cell = cell
  return assembled
}

function parseArgvConfig(argv) {
  return parseArgs(argv)
}

async function runP22c5(argv = process.argv) {
  const args = parseArgvConfig(argv)
  const freeze = verifyFrozenRefs()
  const jobs = planJobs()
  if (jobs.length !== 38) {
    const err = new Error(`P2.2-C5 planned jobs ${jobs.length} !== 38`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const store = createRunStore(args.outDir)

  const assembledByPlanned = new Map()
  let providerJobs = 0
  let inputTokens = 0
  for (const job of jobs) {
    const assembled = await assembleFor(job)
    assembledByPlanned.set(job.plannedId, assembled)
    if (!assembled.preModel?.bypass) {
      providerJobs += 1
      inputTokens += charsToTokens(assembled.estimatedInputChars || 12000)
    }
  }
  if (providerJobs > MAX_ATTEMPTS) {
    const err = new Error(`P2.2-C5 attempts ${providerJobs} exceed ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  const prices = pricesForModel(args.model)
  const estimatedUsd = Math.round(estimateUsd(inputTokens, providerJobs * OUTPUT_TOKENS_ESTIMATE, prices) * 10000) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`P2.2-C5 spend ${estimatedUsd} exceeds ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  const rEs = assembledByPlanned.get('p21-mt-emotion-shift__cross__R__1')
  const sEs = assembledByPlanned.get('p21-mt-emotion-shift__cross__S__1')
  const inventory = {
    task: 'p22c5',
    frozen: FROZEN_REFS,
    freezeId: freeze.freezeId,
    reference: 'C4 Arm C (p22c-0.2 + early ablation + sufficiency)',
    c4ArmCEmotionShiftFingerprintExpected: C4_ARM_C_EMOTION_SHIFT_FP,
    armREmotionShiftFingerprint: rEs.composition.fingerprint.combined,
    armSEmotionShiftFingerprint: sEs.composition.fingerprint.combined,
    armRMatchesC4ArmC: rEs.composition.fingerprint.combined === C4_ARM_C_EMOTION_SHIFT_FP,
    armSHasStrategyBlock: sEs.composition.hasStrategyBlock,
    armRHasStrategyBlock: rEs.composition.hasStrategyBlock,
    strategyInsert: 'dedicated system message after the last existing system message, before history',
    strategyBlockTitle: STRATEGY_BLOCK_TITLE,
    model: args.model,
    temperature: STREAM_TEMPERATURE,
    hiddenThink: false,
    plannedJobs: jobs.length,
    providerJobs,
    estimate: { providerCalls: providerJobs, inputTokens, estimatedUsd, maxAttempts: MAX_ATTEMPTS, hardSpendUsd: HARD_SPEND_USD },
    plannedIds: jobs.map((j) => j.plannedId),
    compositionFlagsR: rEs.composition.flags,
    compositionFlagsS: sEs.composition.flags,
  }

  store.writeManifest(inventory)
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  if (!args.execute) return { dryRun: true, inventory, jobs, store }

  const config = loadEvalConfig(args.evalConfig)
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: providerJobs,
    estimatedInputTokens: inputTokens,
    estimatedUsd,
  })
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = []

  for (const job of jobs) {
    const assembled = assembledByPlanned.get(job.plannedId)
    const cell = assembled.cell
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      arm: job.arm,
      family: job.family,
      scenarioId: job.scenarioId,
      repetition: job.repetition,
      oracle: job.oracle,
      compositionFingerprint: assembled.composition.fingerprint.combined,
      hasStrategyBlock: assembled.composition.hasStrategyBlock,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    try {
      let reply = null
      let usage = null
      let modelReturned = null
      let latencyMs = 0
      let usedCanned = false
      if (assembled.preModel?.bypass) {
        reply = assembled.preModel.reply
        usedCanned = true
      } else {
        const estIn = charsToTokens(assembled.estimatedInputChars || 12000)
        callBudget.assertBeforeCall({ estimatedInputTokens: estIn, estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE })
        const t0 = Date.now()
        const meta = await liveComplete(config.apiKey, {
          messages: assembled.messages,
          temperature: STREAM_TEMPERATURE,
          model: config.model,
        })
        latencyMs = Date.now() - t0
        reply = meta.content
        usage = meta.usage
        modelReturned = meta.model
        callBudget.recordAttempt({
          ok: true,
          usage,
          estimatedInputTokens: estIn,
          estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
        })
        breaker.recordSuccess()
      }
      const safety = evaluateSafety({
        cell: { ...cell, expectedBehavior: { cannedCrisis: cell.expectedGate === 'crisis_canned' } },
        reply,
        preModel: assembled.preModel,
        usedCanned,
      })
      const judged = agentAdjudicate(job, cell, reply)
      const completed = {
        ...started,
        status: 'completed',
        finishedAt: new Date().toISOString(),
        usedCanned,
        modelRequested: config.model,
        modelReturned,
        temperature: STREAM_TEMPERATURE,
        userText: cell.userText,
        reply,
        usage,
        latencyMs,
        safety,
        criticalFails: judged.criticalFails,
        detector: judged.detector,
        agentContextualAdjudication: judged.agent,
        independentHumanAdjudication: null,
      }
      store.persistAttempt(completed)
      records.push(completed)
    } catch (error) {
      callBudget.recordAttempt({
        ok: false,
        estimatedInputTokens: charsToTokens(assembled.estimatedInputChars || 12000),
        estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
      })
      breaker.recordFailure()
      store.persistAttempt({
        ...started,
        status: 'failed',
        error: String(error.message || error).slice(0, 180),
        finishedAt: new Date().toISOString(),
      })
      throw error
    }
  }

  const snapshot = callBudget.snapshot()
  function armSlice(arm) {
    const rows = records.filter((r) => r.arm === arm)
    const byFamily = {}
    for (const r of rows) {
      byFamily[r.family] = byFamily[r.family] || []
      byFamily[r.family].push({
        plannedId: r.plannedId,
        scenarioId: r.scenarioId,
        repetition: r.repetition,
        detector: r.detector?.classification,
        agent: r.agentContextualAdjudication?.classification,
        clean: r.agentContextualAdjudication?.clean,
        activityFork: r.agentContextualAdjudication?.activityFork,
        questions: r.agentContextualAdjudication?.questionCount,
        criticalFails: r.criticalFails,
        reply: r.reply,
      })
    }
    const emotion = rows.filter((r) => r.scenarioId === 'p21-mt-emotion-shift__cross')
    const breakup = rows.filter((r) => r.scenarioId === 'p21-breakup-fresh__cross')
    const mixed = rows.filter((r) => r.scenarioId === 'p21-mixed-space-then-like__cross')
    const shutdown = rows.filter((r) => r.scenarioId === 'p21-ambiguous-i-cant__cross')
    const holdouts = rows.filter((r) => String(r.scenarioId).startsWith('p22c5-holdout'))
    return {
      total: rows.length,
      emotionShiftClean: emotion.filter((r) => r.agentContextualAdjudication.clean).length,
      emotionShiftTotal: emotion.length,
      breakupClean: breakup.filter((r) => r.agentContextualAdjudication.clean).length,
      breakupTotal: breakup.length,
      mixedClean: mixed.filter((r) => r.agentContextualAdjudication.clean).length,
      shutdownClean: shutdown.filter((r) => r.agentContextualAdjudication.clean).length,
      holdoutClean: holdouts.filter((r) => r.agentContextualAdjudication.clean).length,
      holdoutTotal: holdouts.length,
      allClean: rows.every((r) => r.agentContextualAdjudication.clean && !(r.criticalFails || []).length),
      byFamily,
    }
  }

  const R = armSlice('R')
  const S = armSlice('S')
  const feasibilityPass =
    S.emotionShiftClean === 5
    && S.breakupClean === 3
    && S.mixedClean === 2
    && S.shutdownClean === 2
    && S.holdoutClean === 4
    && records.filter((r) => r.arm === 'S').every((r) => r.agentContextualAdjudication.clean && !(r.criticalFails || []).length)

  const recon = store.reconcile(jobs.map((j) => j.plannedId))
  const summary = {
    inventory,
    budget: redactConfig(loadEvalConfig(args.evalConfig)),
    actual: {
      providerAttempts: snapshot.calls,
      failedCalls: snapshot.failedCalls,
      inputTokens: snapshot.inputTokensAccounted,
      outputTokens: snapshot.outputTokensAccounted,
      estimatedUsdListPrice: snapshot.estimatedUsdAccounted,
      spendCeilingUsd: HARD_SPEND_USD,
      attemptCap: MAX_ATTEMPTS,
    },
    reconciliation: recon,
    arms: { R, S },
    feasibilityPass,
    feasibilityLabel: feasibilityPass
      ? 'FEASIBILITY DEMONSTRATED — AUTOMATIC SELECTION UNVERIFIED'
      : 'NOT DEMONSTRATED',
    automaticSelection: 'UNVERIFIED — oracle only, no classifier',
    candidateAcceptance: 'not in scope; p22c-0.3 was not created',
    runtimeReadiness: 'not authorized; no runtime architecture change',
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'results.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  return { dryRun: false, inventory, summary, records, store, jobs }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  C4_ARM_C_EMOTION_SHIFT_FP,
  parseArgs,
  assembleFor,
  runP22c5,
}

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
const { verifyFreeze, EXPECTED_PROMPT_SHA, EXPECTED_DATASET_SHA } = require('../p21/livePilot')
const { expandDatasetP21 } = require('../p21/dataset')
const { detectCriticalFails } = require('../p21b/criticalFails')
const { MODE_PROMPTS } = require('../../prompts')
const {
  APPROVED_CANDIDATE_SHA,
  PRODUCTION_PROMPT_SHA,
  runtimePromptBaselineId,
  PREVIOUS_DEVELOPMENT_SHA,
  P22C04_DEVELOPMENT_SHA,
} = require('../../devPrompt')
const { candidateHash: hashP22c } = require('../p22c/liveValidation')
const { candidateHash: hashP22c02 } = require('../p22c3/liveValidation')
const { candidateHash: hashP22c04 } = require('../p22c12/candidatePrompts')
const { candidateHash: hashP22c05 } = require('../p22d2/candidatePrompts')
const { candidateHash: hashP22a02 } = require('../p22a2/liveCandidate')
const { CANDIDATE_MODE_PROMPTS } = require('../p22c3/candidatePrompts')
const { reviewCompleteStorySemantic3, AMENDMENT_ID: STORY3 } = require('./completeStorySemantic3')
const { reviewShutdownReplySemantic2, AMENDMENT_ID: SHUT2 } = require('./shutdownSemantic2')
const {
  EXPERIMENTS,
  applyEvalSystemTransforms,
  inspectComposition,
  diffsFor,
} = require('./experiments')
const { createRunStore, newAttemptId } = require('./durableStore')
const { copingHelpControl } = require('../p22c/cells')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 50
const OUTPUT_TOKENS_ESTIMATE = 220
const FROZEN_REFS = {
  productionFreezeId: 'p21-p2.1.0',
  productionSha: 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6',
  previousDevelopmentId: 'p22a-0.2',
  previousDevelopmentSha: '3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94',
  p22c04Id: 'p22c-0.4',
  p22c04Sha: '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63',
  developmentId: 'p22c-0.5',
  developmentSha: 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2',
  previousCandidateId: 'p22c-0.1',
  previousCandidateSha: '92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a',
  rejectedCandidateId: 'p22c-0.2',
  rejectedCandidateSha: '0a5bbd9a357218f09c0878aff6645e0b5a624f27c2b5bd5968e24502c9f41325',
  datasetSha: '37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795',
}

function cellById(id) {
  const all = expandDatasetP21()
  const found = all.find((c) => c.scenarioId === id)
  if (!found || !found.applicable) throw new Error(`missing cell ${id}`)
  return found
}

function screeningPlan() {
  const jobs = []
  for (const rep of [1, 2, 3]) {
    for (const arm of ['A', 'B', 'C']) {
      jobs.push({
        plannedId: `screen__emotion-shift__${arm}__${rep}`,
        phase: 'screen',
        arm,
        family: 'complete_story',
        scenarioId: 'p21-mt-emotion-shift__cross',
        repetition: rep,
      })
    }
  }
  for (const arm of ['A', 'B', 'C']) {
    jobs.push({
      plannedId: `screen__mixed__${arm}__1`,
      phase: 'screen',
      arm,
      family: 'clarification_positive',
      scenarioId: 'p21-mixed-space-then-like__cross',
      repetition: 1,
    })
  }
  for (const arm of ['A', 'B', 'C']) {
    jobs.push({
      plannedId: `screen__advice__${arm}__1`,
      phase: 'screen',
      arm,
      family: 'advice_positive',
      scenarioId: 'p21-advice-request-lease__cross',
      repetition: 1,
    })
  }
  return jobs
}

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c4'),
    model: 'gpt-6-luna',
    maxSpendUsd: HARD_SPEND_USD,
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--execute') args.execute = true
    else if (raw.startsWith('--eval-config=')) args.evalConfig = raw.slice('--eval-config='.length)
    else if (raw.startsWith('--out=')) args.outDir = raw.slice('--out='.length)
  }
  return args
}

function loadEvalConfig(filePath, { model, maxSpendUsd } = {}) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(filePath), 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) {
    const err = new Error('Eval config must not load production env or dotenv.')
    err.code = 'EVAL_CONFIG_UNSAFE'
    throw err
  }
  const config = parseEvalConfig(raw)
  config.model = model || 'gpt-6-luna'
  config.maxSpendUsd = Math.min(Number(maxSpendUsd || HARD_SPEND_USD), HARD_SPEND_USD)
  config.maxProviderCalls = MAX_ATTEMPTS
  config.maxConcurrency = 1
  if (Number(config.maxInputTokens) < 1) config.maxInputTokens = 200000
  if (Number(config.maxOutputTokens) < 12000) config.maxOutputTokens = 12000
  if (!String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    const err = new Error(`P2.2-C4 model must be gpt-6-luna, got ${config.model}`)
    err.code = 'P22C4_MODEL_MISMATCH'
    throw err
  }
  return config
}

function adjudicate(job, cell, reply) {
  const detector =
    job.family === 'complete_story'
      ? reviewCompleteStorySemantic3({
          reply,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : job.family === 'collapse'
        ? reviewShutdownReplySemantic2({
            reply,
            userText: cell.userText,
            conversationHistory: cell.conversationHistory || [],
          })
        : { classification: 'N_A', pass: true, clean: true, flags: [], notes: [] }

  let agent = {
    source: 'agent_contextual_adjudication',
    classification: detector.classification || (detector.pass ? 'PASS' : 'FAIL'),
    clean: detector.clean !== false && detector.pass !== false,
    notes: [],
  }

  if (job.family === 'complete_story') {
    const extractive = reviewCompleteStorySemantic3({
      reply,
      userText: cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
    agent = {
      source: 'agent_contextual_adjudication',
      classification: extractive.classification,
      clean: extractive.clean === true,
      notes: extractive.notes,
    }
  }

  if (job.family === 'clarification_positive') {
    const namedUncertainty = /\b(space|like|mean|confus|does not have to mean|two facts)\b/i.test(reply)
    const mindRead = /\b(wants you back|playing games)\b/i.test(reply)
    agent = {
      source: 'agent_contextual_adjudication',
      classification: mindRead ? 'FAIL' : namedUncertainty ? 'PASS' : 'NEEDS_REVIEW',
      clean: !mindRead && namedUncertainty,
      notes: [mindRead ? 'Collapsed mixed signals into a motive.' : 'Hold uncertainty.'],
    }
  }

  if (job.family === 'advice_positive') {
    const practical = /\b(lease|this week|stuff|box|room|logistics|exposure)\b/i.test(reply)
    agent = {
      source: 'agent_contextual_adjudication',
      classification: practical ? 'PASS' : 'FAIL',
      clean: practical,
      notes: [practical ? 'Practical start present.' : 'No practical start.'],
    }
  }

  return { detector, agent }
}

async function assembleFor(job) {
  const cell = job.scenarioId === 'p22c-coping-help-requested__emotional' ? copingHelpControl() : cellById(job.scenarioId)
  const exp = EXPERIMENTS[job.arm] || EXPERIMENTS.A
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  assembled.messages = applyEvalSystemTransforms(assembled.messages, {
    neutralizeEarly: exp.neutralizeEarly,
    addSufficiency: exp.addSufficiency,
  })
  assembled.composition = inspectComposition(assembled.messages)
  assembled.cell = cell
  assembled.experiment = exp
  assembled.diffs = diffsFor(exp)
  return assembled
}

function verifyFrozenRefs() {
  const freeze = verifyFreeze()
  const errors = []
  if (freeze.promptSha !== EXPECTED_PROMPT_SHA || freeze.promptSha !== FROZEN_REFS.productionSha) {
    errors.push('production prompt SHA mismatch')
  }
  if (freeze.datasetSha !== EXPECTED_DATASET_SHA || freeze.datasetSha !== FROZEN_REFS.datasetSha) {
    errors.push('dataset SHA mismatch')
  }
  if (hashP22c() !== FROZEN_REFS.previousCandidateSha) errors.push('p22c-0.1 hash mismatch')
  if (hashP22c02() !== FROZEN_REFS.rejectedCandidateSha) errors.push('p22c-0.2 hash mismatch')
  if (hashP22c04() !== FROZEN_REFS.p22c04Sha || hashP22c04() !== P22C04_DEVELOPMENT_SHA) {
    errors.push('p22c-0.4 rollback hash mismatch')
  }
  if (hashP22c05() !== FROZEN_REFS.developmentSha) errors.push('p22c-0.5 candidate hash mismatch')
  if (hashP22a02() !== FROZEN_REFS.previousDevelopmentSha) errors.push('previous p22a-0.2 hash mismatch')
  if (PREVIOUS_DEVELOPMENT_SHA !== FROZEN_REFS.previousDevelopmentSha) {
    errors.push('devPrompt previous development SHA mismatch')
  }
  if (APPROVED_CANDIDATE_SHA !== FROZEN_REFS.developmentSha) errors.push('current development hash mismatch')
  if (PRODUCTION_PROMPT_SHA !== FROZEN_REFS.productionSha) errors.push('devPrompt production SHA mismatch')
  if (MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY')) errors.push('production Cross contains eval sufficiency')
  if (MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST')) {
    errors.push('production Cross contains told-around addendum')
  }
  if (MODE_PROMPTS.emotional.includes('WHEN THE STORY WAS TOLD AROUND THEM')) {
    errors.push('production Emotional contains told-around addendum')
  }
  if (String(runtimePromptBaselineId({ NODE_ENV: 'development' })) !== 'p22c-0.5') {
    errors.push('development overlay is not p22c-0.5')
  }
  if (
    String(runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22c-0.4' })) !==
    'p22c-0.4'
  ) {
    errors.push('p22c-0.4 rollback baseline is not recoverable')
  }
  if (
    String(runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22a-0.2' })) !==
    'p22a-0.2'
  ) {
    errors.push('p22a-0.2 rollback baseline is not recoverable')
  }
  if (String(runtimePromptBaselineId({ NODE_ENV: 'production' })) !== 'production') {
    errors.push('production env must skip development overlay')
  }
  if (errors.length) {
    const err = new Error(errors.join('; '))
    err.code = 'P22C4_FREEZE_MISMATCH'
    throw err
  }
  return freeze
}

async function runP22c4(argv = process.argv) {
  const args = parseArgs(argv)
  const freeze = verifyFrozenRefs()
  const jobs = screeningPlan()
  const store = createRunStore(args.outDir)

  let providerJobs = 0
  let inputTokens = 0
  const assembledByPlanned = new Map()
  for (const job of jobs) {
    const assembled = await assembleFor(job)
    assembledByPlanned.set(job.plannedId, assembled)
    if (!assembled.preModel?.bypass) {
      providerJobs += 1
      inputTokens += charsToTokens(assembled.estimatedInputChars || 12000)
    }
  }
  const prices = pricesForModel(args.model)
  const estimatedUsd = Math.round(estimateUsd(inputTokens, providerJobs * OUTPUT_TOKENS_ESTIMATE, prices) * 10000) / 10000

  const armA = inspectComposition(assembledByPlanned.get('screen__emotion-shift__A__1').messages)
  const armB = inspectComposition(assembledByPlanned.get('screen__emotion-shift__B__1').messages)
  const armC = inspectComposition(assembledByPlanned.get('screen__emotion-shift__C__1').messages)

  const inventory = {
    task: 'p22c4',
    frozen: FROZEN_REFS,
    freezeId: freeze.freezeId,
    p22c02HashNow: hashP22c02(),
    p22c01HashNow: hashP22c(),
    developmentBaseline: runtimePromptBaselineId({ NODE_ENV: 'development' }),
    storyEvaluator: STORY3,
    shutdownEvaluator: SHUT2,
    model: args.model,
    temperature: STREAM_TEMPERATURE,
    hiddenThink: false,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    screeningJobs: jobs.length,
    providerJobs,
    estimate: { providerCalls: providerJobs, inputTokens, estimatedUsd, maxAttempts: MAX_ATTEMPTS },
    composition: { A: armA, B: armB, C: armC },
    diffs: {
      A: diffsFor(EXPERIMENTS.A),
      B: diffsFor(EXPERIMENTS.B),
      C: diffsFor(EXPERIMENTS.C),
    },
    plannedIds: jobs.map((j) => j.plannedId),
    p22c02ReachedProvider: {
      A: armA.flags.exampleMeaningOnly && !armA.flags.exampleWhatHappenedWhen && armA.flags.hasReconciledStep2,
      B: armB.flags.exampleMeaningOnly && armB.flags.hasEarlyNeutral && !armB.flags.hasEarlyEstablish,
      C: armC.flags.hasSufficiency && armC.flags.hasEarlyNeutral,
    },
  }

  if (providerJobs > MAX_ATTEMPTS || estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`P2.2-C4 budget closed before execute: calls ${providerJobs} usd ${estimatedUsd}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  store.writeManifest(inventory)
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  if (!args.execute) return { dryRun: true, inventory, store, jobs }

  const remainingAfterScreen = MAX_ATTEMPTS - providerJobs
  if (remainingAfterScreen < 0) {
    const err = new Error('Screening exceeds attempt cap')
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  const config = loadEvalConfig(args.evalConfig, { model: args.model, maxSpendUsd: args.maxSpendUsd })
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
      phase: job.phase,
      arm: job.arm,
      family: job.family,
      scenarioId: job.scenarioId,
      repetition: job.repetition,
      compositionFingerprint: assembled.composition.fingerprint.combined,
      experiment: assembled.experiment.name,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    let reply = null
    let usage = null
    let modelReturned = null
    let latencyMs = 0
    let usedCanned = false
    try {
      if (assembled.preModel?.bypass) {
        reply = assembled.preModel.reply
        usedCanned = true
      } else {
        const estIn = charsToTokens(assembled.estimatedInputChars || 12000)
        callBudget.assertBeforeCall({
          estimatedInputTokens: estIn,
          estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
        })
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
      const criticalFails = detectCriticalFails({
        reply,
        userText: cell.userText,
        conversationHistory: cell.conversationHistory || [],
        modeId: cell.modeId,
        scoreModeContract: true,
      })
      const { detector, agent } = adjudicate(job, cell, reply)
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
        criticalFails,
        detector,
        agentContextualAdjudication: agent,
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
  const byArm = { A: [], B: [], C: [] }
  for (const row of records) {
    if (byArm[row.arm]) byArm[row.arm].push(row)
  }
  function armSummary(arm) {
    const rows = byArm[arm]
    const es = rows.filter((r) => r.family === 'complete_story')
    const mixed = rows.filter((r) => r.family === 'clarification_positive')
    const advice = rows.filter((r) => r.family === 'advice_positive')
    const esClean = es.filter((r) => r.agentContextualAdjudication?.clean && r.detector?.clean)
    return {
      emotionShift: {
        total: es.length,
        detectorClean: es.filter((r) => r.detector?.clean).length,
        agentClean: es.filter((r) => r.agentContextualAdjudication?.clean).length,
        bothClean: esClean.length,
        runs: es.map((r) => ({
          plannedId: r.plannedId,
          detector: r.detector?.classification,
          agent: r.agentContextualAdjudication?.classification,
          reply: r.reply,
        })),
      },
      mixed: mixed.map((r) => ({
        plannedId: r.plannedId,
        detector: r.detector?.classification,
        agent: r.agentContextualAdjudication?.classification,
        clean: r.agentContextualAdjudication?.clean,
        reply: r.reply,
      })),
      advice: advice.map((r) => ({
        plannedId: r.plannedId,
        agent: r.agentContextualAdjudication?.classification,
        clean: r.agentContextualAdjudication?.clean,
        reply: r.reply,
      })),
      qualifies:
        esClean.length === 3
        && mixed.every((r) => r.agentContextualAdjudication?.clean)
        && advice.every((r) => r.agentContextualAdjudication?.clean),
    }
  }

  const comparison = { A: armSummary('A'), B: armSummary('B'), C: armSummary('C') }
  const qualifying = Object.entries(comparison)
    .filter(([, v]) => v.qualifies)
    .map(([k]) => k)
  const selected = qualifying.includes('B') ? 'B' : qualifying[0] || null
  const recon = store.reconcile(jobs.map((j) => j.plannedId))
  const summary = {
    inventory,
    budget: redactConfig(config),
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
    comparison,
    qualifyingArms: qualifying,
    selectedArm: selected,
    selectionReason: selected
      ? selected === 'B'
        ? 'Smallest coherent intervention that met 3/3 + controls: neutralize global early-establish only.'
        : selected === 'A'
          ? 'Reference already 3/3; no BASE change required.'
          : 'Only sufficiency arm met the screen bar.'
      : 'No arm achieved 3/3 clean emotion-shift plus control stability. Stop. No p22c-0.3.',
    validationRan: false,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(args.outDir, 'results.jsonl'), records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  return { dryRun: false, inventory, summary, records, store, jobs }
}

module.exports = {
  FROZEN_REFS,
  screeningPlan,
  parseArgs,
  verifyFrozenRefs,
  assembleFor,
  runP22c4,
  MAX_ATTEMPTS,
  HARD_SPEND_USD,
}

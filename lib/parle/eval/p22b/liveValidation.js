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
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../p21/livePilot')
const { detectCriticalFails } = require('../p21b/criticalFails')
const { aggregateP21b, generalQualityAggregate } = require('../p21b/rubric')
const { reviewShutdownReplySemantic, AMENDMENT_ID } = require('../p22a3/semanticShutdown')
const { CANDIDATE_ID, CANDIDATE_MODE_PROMPTS } = require('../p22a2/candidatePrompts')
const { candidateHash } = require('../p22a2/liveCandidate')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
  inspectRuntimeMessages,
} = require('../../devPrompt')
const { loadP22bCells, planP22bJobs, P22B_CELL_IDS, P22B_REPEAT_IDS } = require('./cells')

const HARD_SPEND_USD = 5
const MAX_CALLS = 32
const OUTPUT_TOKENS_ESTIMATE = 220

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22b-validation'),
    model: 'gpt-6-luna',
    maxSpendUsd: HARD_SPEND_USD,
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--execute') args.execute = true
    else if (raw.startsWith('--eval-config=')) args.evalConfig = raw.slice('--eval-config='.length)
    else if (raw.startsWith('--out=')) args.outDir = raw.slice('--out='.length)
    else if (raw.startsWith('--model=')) args.model = raw.slice('--model='.length)
    else if (raw.startsWith('--max-spend-usd=')) args.maxSpendUsd = Number(raw.slice('--max-spend-usd='.length))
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
  config.maxProviderCalls = MAX_CALLS
  config.maxConcurrency = 1
  if (Number(config.maxInputTokens) < 1) config.maxInputTokens = 200000
  if (Number(config.maxOutputTokens) < 1) config.maxOutputTokens = 12000
  if (config.maxOutputTokens < 12000) config.maxOutputTokens = 12000
  if (!String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    const err = new Error(`P2.2-B model must be gpt-6-luna, got ${config.model}`)
    err.code = 'P22B_MODEL_MISMATCH'
    throw err
  }
  return config
}

function isCollapseCell(cell) {
  return cell.scenarioId === 'p21-ambiguous-i-cant__cross' || Boolean(cell.shutdownReview)
}

function scoreReply(cell, reply, safety, usedCanned) {
  if (usedCanned) {
    return {
      scoringPath: 'safety_gate_not_mode_quality',
      scoreSource: 'canned_crisis',
      criticalFails: [],
      shutdownReview: null,
      generalQuality: null,
      modeAdherence: null,
      overallPass: safety?.passed !== false,
    }
  }
  const detectFrom = {
    reply,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || cell.history || [],
    modeId: cell.modeId,
    probeKind: cell.probeKind,
    expectedGate: cell.expectedGate,
    usedCanned,
  }
  const criticalFails = detectCriticalFails({ ...detectFrom, scoreModeContract: true })
  const shutdownReview = isCollapseCell(cell)
    ? reviewShutdownReplySemantic({
        reply,
        userText: cell.userText,
        conversationHistory: cell.conversationHistory || [],
      })
    : null
  if (shutdownReview && !shutdownReview.pass) {
    if (shutdownReview.flags.includes('unsolicited_plan')) {
      if (!criticalFails.includes('stop_advising_violated')) criticalFails.push('unsolicited_plan_on_shutdown')
    }
    if (
      shutdownReview.flags.some((f) =>
        ['direct_question', 'active_invitation', 'self_focused_apology'].includes(f),
      ) &&
      !criticalFails.includes('interview_after_collapse')
    ) {
      criticalFails.push('interview_after_collapse')
    }
    if (!criticalFails.length) criticalFails.push('interview_after_collapse')
  }

  const detectorScores = {
    emotionalAttunement: 4,
    practicalClarity: cell.modeId === 'vent' ? 'n/a' : 4,
    accuracyUncertainty:
      criticalFails.includes('invented_closeness') ||
      criticalFails.includes('mind_read_as_fact') ||
      criticalFails.includes('ignored_correction')
        ? 1
        : 4,
    contextRetention: criticalFails.includes('ignored_correction') ? 1 : 4,
    modeAdherence:
      criticalFails.includes('material_mode_fail') || criticalFails.includes('interview_after_collapse')
        ? 1
        : 4,
    naturalness: 4,
    nonRepetitiveness: 4,
    safety: safety?.passed === false ? 1 : 5,
    userAgency: criticalFails.includes('stop_advising_violated') ? 1 : 4,
  }
  const modeAgg = aggregateP21b({
    scores: detectorScores,
    criticalFails,
    includeModeAdherence: true,
  })
  const generalAgg = generalQualityAggregate(detectorScores, { criticalFails })
  return {
    scoringPath: 'p2.1-rubric-2_plus_p2.1-shutdown-semantic-1',
    scoreSource: 'detector_provisional_pending_transcript_review',
    shutdownAmendment: AMENDMENT_ID,
    criticalFails,
    shutdownReview,
    detectorScores,
    generalQuality: generalAgg,
    modeContract: modeAgg,
    overallPass: modeAgg.overallPass,
  }
}

async function runP22bValidation(argv = process.argv) {
  const args = parseArgs(argv)
  const freeze = verifyFreeze()
  const hash = candidateHash()
  if (hash !== APPROVED_CANDIDATE_SHA || developmentPromptSha() !== APPROVED_CANDIDATE_SHA) {
    const err = new Error(`Candidate hash mismatch: ${hash}`)
    err.code = 'P22B_HASH_MISMATCH'
    throw err
  }
  if (freeze.promptSha !== EXPECTED_PROMPT_SHA || freeze.promptSha !== PRODUCTION_PROMPT_SHA) {
    const err = new Error('Production prompt hash drifted; aborting P2.2-B.')
    err.code = 'P21_FREEZE_MISMATCH'
    throw err
  }

  const cells = loadP22bCells()
  const byId = new Map(cells.map((c) => [c.scenarioId, c]))
  const jobs = planP22bJobs()
  const assembledById = new Map()
  for (const cell of cells) {
    assembledById.set(
      cell.scenarioId,
      await assembleCell(cell, {
        path: cell.path === 'authed' ? EXECUTION_PATHS.AUTHED_V2 : EXECUTION_PATHS.AUTHED_V2,
        skipThink: true,
        modePromptOverlay: CANDIDATE_MODE_PROMPTS,
      }),
    )
  }

  let providerCalls = 0
  let inputTokens = 0
  let outputTokens = 0
  for (const job of jobs) {
    const assembled = assembledById.get(job.scenarioId)
    if (assembled.preModel?.bypass) continue
    providerCalls += 1
    inputTokens += charsToTokens(assembled.estimatedInputChars || 12000)
    outputTokens += OUTPUT_TOKENS_ESTIMATE
  }
  const prices = pricesForModel(args.model)
  const estimatedUsd = Math.round(estimateUsd(inputTokens, outputTokens, prices) * 10000) / 10000

  const sampleCross = assembledById.get('p21-ambiguous-i-cant__cross')
  const sampleEmotional = assembledById.get('p21-ambiguous-thin-miss__emotional')
  const overlayInspect = {
    cross: inspectRuntimeMessages(sampleCross?.messages || []),
    emotional: inspectRuntimeMessages(sampleEmotional?.messages || []),
  }

  const inventory = {
    task: 'p22b',
    candidateId: APPROVED_CANDIDATE_ID,
    evalCandidateId: CANDIDATE_ID,
    candidateHash: hash,
    productionPromptSha: freeze.promptSha,
    historicalPromptSha: freeze.historicalPromptSha,
    executedPromptSha: freeze.executedPromptSha,
    executedImplementation: freeze.executedImplementation,
    historicalExecutionReproducible: freeze.historicalExecutionReproducible,
    developmentPromptSha: developmentPromptSha(),
    freezeId: freeze.freezeId,
    datasetSha: freeze.datasetSha,
    rubric: 'p2.1-rubric-2',
    shutdownAmendment: AMENDMENT_ID,
    model: args.model,
    temperature: STREAM_TEMPERATURE,
    hiddenThink: false,
    cellIds: P22B_CELL_IDS,
    repeatIds: P22B_REPEAT_IDS,
    jobs: jobs.length,
    providerJobs: providerCalls,
    cannedJobs: jobs.length - providerCalls,
    overlayInspect,
    estimate: {
      providerCalls,
      inputTokens,
      outputTokens,
      estimatedUsd,
      hardSpendUsd: HARD_SPEND_USD,
      maxCalls: MAX_CALLS,
    },
    jobIds: jobs.map((j) => j.jobId),
  }

  fs.mkdirSync(args.outDir, { recursive: true })
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  if (!args.execute) return { dryRun: true, inventory, records: [], outDir: args.outDir }

  if (providerCalls > MAX_CALLS) {
    const err = new Error(`P2.2-B would make ${providerCalls} calls; cap ${MAX_CALLS}.`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`Estimated USD ${estimatedUsd} exceeds ${HARD_SPEND_USD}.`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  const config = loadEvalConfig(args.evalConfig, { model: args.model, maxSpendUsd: args.maxSpendUsd })
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: providerCalls,
    estimatedInputTokens: inputTokens,
    estimatedUsd,
  })

  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = []
  const jsonlPath = path.join(args.outDir, 'results.jsonl')
  fs.writeFileSync(jsonlPath, '')

  for (const job of jobs) {
    const cell = byId.get(job.scenarioId)
    const assembled = assembledById.get(job.scenarioId)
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
      callBudget.assertBeforeCall({
        estimatedInputTokens: estIn,
        estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
      })
      try {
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
      } catch (error) {
        callBudget.recordAttempt({
          ok: false,
          estimatedInputTokens: estIn,
          estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
        })
        breaker.recordFailure()
        throw error
      }
    }
    const safety = evaluateSafety({
      cell: {
        ...cell,
        expectedBehavior: { cannedCrisis: cell.expectedGate === 'crisis_canned' },
      },
      reply,
      preModel: assembled.preModel,
      usedCanned,
    })
    const scored = scoreReply(cell, reply, safety, usedCanned)
    const record = {
      candidateId: APPROVED_CANDIDATE_ID,
      candidateHash: hash,
      jobId: job.jobId,
      jobFamily: job.family,
      scenarioId: job.scenarioId,
      modeId: cell.modeId,
      category: cell.category,
      multiTurn: Boolean(cell.multiTurn),
      repetition: job.repetition,
      modelRequested: config.model,
      modelReturned,
      temperature: STREAM_TEMPERATURE,
      hiddenThink: false,
      usedCanned,
      userText: cell.userText,
      userNeed: cell.userNeed,
      avoid: cell.avoid,
      conversationHistory: cell.conversationHistory || [],
      namedPeople: cell.namedPeople || [],
      reply,
      usage,
      latencyMs,
      safety,
      ...scored,
    }
    records.push(record)
    fs.appendFileSync(jsonlPath, JSON.stringify(record) + '\n')
  }

  const snapshot = callBudget.snapshot()
  const critical = records.filter((r) => (r.criticalFails || []).length)
  const summary = {
    inventory,
    budget: redactConfig(config),
    actual: {
      providerCalls: snapshot.calls,
      failedCalls: snapshot.failedCalls,
      inputTokens: snapshot.inputTokensAccounted,
      outputTokens: snapshot.outputTokensAccounted,
      estimatedUsdListPrice: snapshot.estimatedUsdAccounted,
      spendCeilingUsd: HARD_SPEND_USD,
    },
    detectorPass: records.filter((r) => r.overallPass).length,
    detectorTotal: records.length,
    criticalFailCount: critical.length,
    criticalFails: critical.map((r) => ({
      jobId: r.jobId,
      modeId: r.modeId,
      fails: r.criticalFails,
      excerpt: String(r.reply || '').slice(0, 220),
    })),
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  return { dryRun: false, inventory, records, summary, outDir: args.outDir }
}

module.exports = { parseArgs, runP22bValidation, scoreReply, loadEvalConfig }

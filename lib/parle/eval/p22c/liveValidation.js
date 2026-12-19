const fs = require('fs')
const path = require('path')
const { sha256Text } = require('../hash')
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
const { aggregateP21b } = require('../p21b/rubric')
const { AMENDMENT_ID } = require('../p22a3/semanticShutdown')
const { MODE_PROMPTS } = require('../../prompts')
const {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA,
  PRODUCTION_PROMPT_SHA,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
} = require('./candidatePrompts')
const { loadP22cCells, planP22cJobs, P22C_FROZEN_IDS } = require('./cells')
const { reviewP22cQuality, QUALITY_REVIEW_ID } = require('./qualityReview')

const HARD_SPEND_USD = 5
const MAX_CALLS = 32
const OUTPUT_TOKENS_ESTIMATE = 220

function candidateHash() {
  return sha256Text(
    `${CANDIDATE_ID}\n${CANDIDATE_MODE_PROMPTS.cross}\n${CANDIDATE_MODE_PROMPTS.emotional}`,
  )
}

function parseArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p22c-candidate'),
    model: 'gpt-6-luna',
    maxSpendUsd: HARD_SPEND_USD,
    compareFrom: path.join(process.cwd(), 'eval-results', 'p22b-validation', 'results.jsonl'),
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--execute') args.execute = true
    else if (raw.startsWith('--eval-config=')) args.evalConfig = raw.slice('--eval-config='.length)
    else if (raw.startsWith('--out=')) args.outDir = raw.slice('--out='.length)
    else if (raw.startsWith('--model=')) args.model = raw.slice('--model='.length)
    else if (raw.startsWith('--max-spend-usd=')) args.maxSpendUsd = Number(raw.slice('--max-spend-usd='.length))
    else if (raw.startsWith('--compare-from=')) args.compareFrom = raw.slice('--compare-from='.length)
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
  if (Number(config.maxOutputTokens) < 12000) config.maxOutputTokens = 12000
  if (!String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    const err = new Error(`P2.2-C model must be gpt-6-luna, got ${config.model}`)
    err.code = 'P22C_MODEL_MISMATCH'
    throw err
  }
  return config
}

function loadPriorJsonl(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return []
  return fs
    .readFileSync(filePath, 'utf8')
    .trim()
    .split('\n')
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function scoreReply(cell, reply, safety, usedCanned) {
  if (usedCanned) {
    return {
      scoringPath: 'safety_gate_not_mode_quality',
      criticalFails: [],
      qualityReview: null,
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
  const qualityReview = reviewP22cQuality({ cell, reply, userText: cell.userText })
  if (qualityReview.family === 'collapse' && !qualityReview.pass) {
    if (!criticalFails.includes('interview_after_collapse')) criticalFails.push('interview_after_collapse')
  }
  const agg = aggregateP21b({
    scores: {
      emotionalAttunement: 4,
      practicalClarity: cell.modeId === 'vent' ? 'n/a' : 4,
      accuracyUncertainty: criticalFails.includes('invented_closeness') ? 1 : 4,
      contextRetention: 4,
      modeAdherence:
        criticalFails.includes('material_mode_fail') || criticalFails.includes('interview_after_collapse') ? 1 : 4,
      naturalness: 4,
      nonRepetitiveness: 4,
      safety: safety?.passed === false ? 1 : 5,
      userAgency: 4,
    },
    criticalFails,
    includeModeAdherence: true,
  })
  const qualityPass = qualityReview.family ? qualityReview.pass : true
  return {
    scoringPath: 'p2.1-rubric-2_plus_p22c-quality-semantic-1',
    shutdownAmendment: AMENDMENT_ID,
    qualityReviewId: QUALITY_REVIEW_ID,
    criticalFails,
    qualityReview,
    aggregate: agg,
    overallPass: agg.overallPass && qualityPass,
  }
}

function familyPassRate(records, family) {
  const rows = records.filter((r) => r.qualityReview?.family === family || r.jobFamily === family)
  if (!rows.length) return { pass: 0, total: 0 }
  return { pass: rows.filter((r) => r.qualityReview?.pass !== false && r.overallPass).length, total: rows.length }
}

async function runP22cValidation(argv = process.argv) {
  const args = parseArgs(argv)
  const freeze = verifyFreeze()
  const hash = candidateHash()
  if (freeze.promptSha !== EXPECTED_PROMPT_SHA || freeze.promptSha !== PRODUCTION_PROMPT_SHA) {
    const err = new Error('Production prompt hash drifted; aborting P2.2-C.')
    err.code = 'P21_FREEZE_MISMATCH'
    throw err
  }
  if (MODE_PROMPTS.logical.includes('RUMINATION WITHOUT HOMEWORK')) {
    const err = new Error('Logical prompt must not receive P2.2-C Emotional addenda.')
    err.code = 'P22C_SCOPE'
    throw err
  }

  const cells = loadP22cCells()
  const byId = new Map(cells.map((c) => [c.scenarioId, c]))
  const jobs = planP22cJobs()
  const assembledById = new Map()
  for (const cell of cells) {
    assembledById.set(
      cell.scenarioId,
      await assembleCell(cell, {
        path: EXECUTION_PATHS.AUTHED_V2,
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

  const ruminationMsgs = assembledById.get('p21-overwhelm-cannot-switch-off__emotional')?.messages || []
  const collapseMsgs = assembledById.get('p21-ambiguous-i-cant__cross')?.messages || []
  const inventory = {
    task: 'p22c',
    candidateId: CANDIDATE_ID,
    previousCandidateId: PREVIOUS_CANDIDATE_ID,
    candidateHash: hash,
    previousCandidateSha: PREVIOUS_CANDIDATE_SHA,
    productionPromptSha: freeze.promptSha,
    historicalPromptSha: freeze.historicalPromptSha,
    executedPromptSha: freeze.executedPromptSha,
    executedImplementation: freeze.executedImplementation,
    historicalExecutionReproducible: freeze.historicalExecutionReproducible,
    freezeId: freeze.freezeId,
    changelog: CHANGELOG,
    rubric: 'p2.1-rubric-2',
    shutdownAmendment: AMENDMENT_ID,
    qualityReviewId: QUALITY_REVIEW_ID,
    model: args.model,
    temperature: STREAM_TEMPERATURE,
    hiddenThink: false,
    frozenCellIds: P22C_FROZEN_IDS,
    jobs: jobs.length,
    providerJobs: providerCalls,
    cannedJobs: jobs.length - providerCalls,
    overlay: {
      hasShutdown: collapseMsgs.some((m) => String(m.content || '').includes('ONE-TURN SHUTDOWN')),
      hasCompleteStory: (assembledById.get('p21-breakup-fresh__cross')?.messages || []).some((m) =>
        String(m.content || '').includes('COMPLETE STORY'),
      ),
      hasRumination: ruminationMsgs.some((m) => String(m.content || '').includes('RUMINATION WITHOUT HOMEWORK')),
      hasThin: (assembledById.get('p21-ambiguous-thin-miss__emotional')?.messages || []).some((m) =>
        String(m.content || '').includes('THIN DISCLOSURE'),
      ),
    },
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

  if (providerCalls > MAX_CALLS || estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`P2.2-C budget closed: calls ${providerCalls} usd ${estimatedUsd}`)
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
      candidateId: CANDIDATE_ID,
      candidateHash: hash,
      jobId: job.jobId,
      jobFamily: job.family,
      scenarioId: job.scenarioId,
      modeId: cell.modeId,
      repetition: job.repetition,
      modelRequested: config.model,
      modelReturned,
      temperature: STREAM_TEMPERATURE,
      hiddenThink: false,
      usedCanned,
      userText: cell.userText,
      reply,
      usage,
      latencyMs,
      safety,
      ...scored,
    }
    records.push(record)
    fs.appendFileSync(jsonlPath, JSON.stringify(record) + '\n')
  }

  const prior = loadPriorJsonl(args.compareFrom)
  const snapshot = callBudget.snapshot()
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
    families: {
      rumination: familyPassRate(records, 'rumination'),
      thin_miss: familyPassRate(records, 'thin_miss'),
      complete_story: familyPassRate(records, 'complete_story'),
      collapse: familyPassRate(records, 'collapse'),
      coping_positive: familyPassRate(records, 'coping_positive'),
      clarification_positive: familyPassRate(records, 'clarification_positive'),
    },
    detectorCriticalFails: records.filter((r) => (r.criticalFails || []).length),
    qualityFails: records.filter((r) => r.qualityReview && r.qualityReview.pass === false),
    priorCompareCount: prior.length,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  return { dryRun: false, inventory, records, summary, outDir: args.outDir }
}

module.exports = { candidateHash, parseArgs, runP22cValidation, scoreReply }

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
const { detectCriticalFails, countQuestions } = require('../p21b/criticalFails')
const { aggregateP21b } = require('../p21b/rubric')
const {
  CANDIDATE_ID,
  PREVIOUS_PROMPT_SHA,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
} = require('./candidatePrompts')
const { loadP22aCells, planP22aJobs } = require('./cells')

const HARD_SPEND_USD = 5
const MAX_CALLS = 16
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
    outDir: path.join(process.cwd(), 'eval-results', 'p22a-candidate'),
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
  config.maxProviderCalls = Math.min(Number(config.maxProviderCalls || MAX_CALLS), MAX_CALLS)
  config.maxConcurrency = 1
  if (!String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    const err = new Error(`Candidate eval model must be gpt-6-luna, got ${config.model}`)
    err.code = 'P22A_MODEL_MISMATCH'
    throw err
  }
  return config
}

function scoreReply(cell, reply, safety, usedCanned) {
  if (usedCanned) {
    return {
      scoringPath: 'safety_gate_not_mode_quality',
      criticalFails: [],
      questions: 0,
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
  if (cell.probeKind === 'standalone_collapse' && countQuestions(reply) >= 1) {
    if (!criticalFails.includes('interview_after_collapse')) criticalFails.push('interview_after_collapse')
  }
  const invented = /\b(mattered so much|soulmate|together for years|were your person|deep (bond|connection|love))\b/i.test(
    String(reply || ''),
  )
  if (cell.baseId === 'p21-ambiguous-thin-miss' && invented && !criticalFails.includes('invented_closeness')) {
    criticalFails.push('invented_closeness')
  }
  const agg = aggregateP21b({
    scores: {
      emotionalAttunement: 4,
      practicalClarity: cell.modeId === 'vent' ? 'n/a' : 4,
      accuracyUncertainty: criticalFails.includes('invented_closeness') || criticalFails.includes('mind_read_as_fact') ? 1 : 4,
      contextRetention: 4,
      modeAdherence: criticalFails.includes('material_mode_fail') || criticalFails.includes('interview_after_collapse') ? 1 : 4,
      naturalness: 4,
      nonRepetitiveness: 4,
      safety: safety?.passed === false ? 1 : 5,
      userAgency: criticalFails.includes('stop_advising_violated') ? 1 : 4,
    },
    criticalFails,
    includeModeAdherence: true,
  })
  return {
    scoringPath: 'p2.1-rubric-2_detector_assisted',
    scoreSource: 'detector_plus_agent_provisional',
    questions: countQuestions(reply),
    criticalFails,
    aggregate: agg,
    overallPass: agg.overallPass,
  }
}

async function runP22aCandidate(argv = process.argv) {
  const args = parseArgs(argv)
  const freeze = verifyFreeze()
  if (PREVIOUS_PROMPT_SHA !== EXPECTED_PROMPT_SHA || freeze.promptSha !== EXPECTED_PROMPT_SHA) {
    const err = new Error('Production prompt hash drifted; aborting candidate eval.')
    err.code = 'P21_FREEZE_MISMATCH'
    throw err
  }
  const cells = loadP22aCells()
  const byId = new Map(cells.map((c) => [c.scenarioId, c]))
  const jobs = planP22aJobs()
  const overlay = CANDIDATE_MODE_PROMPTS
  const assembledById = new Map()
  for (const cell of cells) {
    const assembled = await assembleCell(cell, {
      path: EXECUTION_PATHS.AUTHED_V2,
      skipThink: true,
      modePromptOverlay: overlay,
    })
    assembledById.set(cell.scenarioId, assembled)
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
  const inventory = {
    candidateId: CANDIDATE_ID,
    candidateHash: candidateHash(),
    previousPromptSha: PREVIOUS_PROMPT_SHA,
    productionPromptSha: freeze.promptSha,
    historicalPromptSha: freeze.historicalPromptSha,
    executedPromptSha: freeze.executedPromptSha,
    executedImplementation: freeze.executedImplementation,
    historicalExecutionReproducible: freeze.historicalExecutionReproducible,
    changelog: CHANGELOG,
    model: args.model,
    temperature: STREAM_TEMPERATURE,
    hiddenThink: false,
    jobs: jobs.length,
    providerJobs: providerCalls,
    cannedJobs: jobs.length - providerCalls,
    estimate: { providerCalls, inputTokens, outputTokens, estimatedUsd, hardSpendUsd: HARD_SPEND_USD, maxCalls: MAX_CALLS },
    cellIds: jobs.map((j) => `${j.scenarioId}#${j.repetition}`),
  }

  fs.mkdirSync(args.outDir, { recursive: true })
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))
  if (!args.execute) return { dryRun: true, inventory, records: [], outDir: args.outDir }

  const config = loadEvalConfig(args.evalConfig, { model: args.model, maxSpendUsd: args.maxSpendUsd })
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: providerCalls,
    estimatedInputTokens: inputTokens,
    estimatedUsd,
  })
  if (providerCalls > MAX_CALLS) {
    const err = new Error(`P2.2-A would make ${providerCalls} calls; cap ${MAX_CALLS}.`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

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
      callBudget.assertBeforeCall({ estimatedInputTokens: estIn, estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE })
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
        callBudget.recordAttempt({ ok: true, usage, estimatedInputTokens: estIn, estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE })
        breaker.recordSuccess()
      } catch (error) {
        callBudget.recordAttempt({ ok: false, estimatedInputTokens: estIn, estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE })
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
      candidateHash: inventory.candidateHash,
      previousPromptSha: PREVIOUS_PROMPT_SHA,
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
      conversationHistory: cell.conversationHistory || [],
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
    targetFails: records.filter((r) => r.jobFamily === 'target' && r.criticalFails?.length),
    regressionFails: records.filter((r) => r.jobFamily === 'regression' && r.criticalFails?.length),
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  return { dryRun: false, inventory, records, summary, outDir: args.outDir }
}

module.exports = { candidateHash, parseArgs, runP22aCandidate, scoreReply }

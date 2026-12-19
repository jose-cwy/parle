const fs = require('fs')
const path = require('path')
const { hashJson, hashPromptFiles } = require('../hash')
const { hashHistoricalPromptBundle } = require('./historicalBundle')
const { STREAM_TEMPERATURE, pricesForModel } = require('../constants')
const { selectCells } = require('../dataset')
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
const { EXECUTION_PATHS } = require('../constants')
const { GENERIC_COMPARATOR_SYSTEM } = require('./constants')
const { expandDatasetP21, P21_PILOT_IDS, P21_REPEAT_SCENARIO_IDS } = require('./dataset')

const EXPECTED_FREEZE_ID = 'p21-p2.1.0'
const EXPECTED_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const EXPECTED_DATASET_SHA = '37fe5d7602f85fbd7bee1d516795aa631aa60b126a938f5aa983abe81c6c3795'
const HARD_SPEND_USD = 5
const MAX_PILOT_CALLS = 22
const OUTPUT_TOKENS_ESTIMATE = 220

function datasetHashNow() {
  return hashJson(
    expandDatasetP21().map((c) => ({
      id: c.scenarioId,
      mode: c.modeId,
      applicable: c.applicable,
      text: c.userText,
    })),
  )
}

function assertHistoricalPromptIdentity(bundle = hashHistoricalPromptBundle()) {
  if (!bundle || bundle.combined !== EXPECTED_PROMPT_SHA) {
    const err = new Error(
      `Historical prompt snapshot drifted: ${bundle && bundle.combined} !== ${EXPECTED_PROMPT_SHA}`,
    )
    err.code = 'P21_FREEZE_MISMATCH'
    throw err
  }
  return bundle.combined
}

function assertEvaluationIdentity(freeze) {
  if (!freeze || freeze.verifiedIdentity !== 'historical-p21-git-blobs') {
    const err = new Error('Freeze verification did not identify the historical P2.1 blobs')
    err.code = 'P21_IDENTITY_MISMATCH'
    throw err
  }
  if (freeze.executedImplementation !== 'current-working-tree') {
    const err = new Error('Evaluation execution identity is not the current working tree')
    err.code = 'P21_IDENTITY_MISMATCH'
    throw err
  }
  if (freeze.historicalExecutionReproducible !== false) {
    const err = new Error('Historical hash reconstruction was reported as historical execution')
    err.code = 'P21_HISTORICAL_EXECUTION_UNPROVEN'
    throw err
  }
  if (freeze.promptSha !== freeze.historicalPromptSha || freeze.historicalPromptSha !== EXPECTED_PROMPT_SHA) {
    const err = new Error('Reported freeze hash is not the historical P2.1 identity')
    err.code = 'P21_IDENTITY_MISMATCH'
    throw err
  }
  const live = hashPromptFiles(process.cwd()).combined
  if (freeze.executedPromptSha !== live) {
    const err = new Error('Reported executed prompt hash does not match the current working tree')
    err.code = 'P21_IDENTITY_MISMATCH'
    throw err
  }
  if (freeze.executedPromptSha === freeze.historicalPromptSha && freeze.historicalExecutionReproducible) {
    const err = new Error('Current execution was reported as the historical freeze')
    err.code = 'P21_HISTORICAL_EXECUTION_UNPROVEN'
    throw err
  }
  return freeze
}

function verifyFreeze() {
  const prompts = hashHistoricalPromptBundle()
  const executed = hashPromptFiles(process.cwd())
  const dataset = datasetHashNow()
  const errors = []
  if (prompts.combined !== EXPECTED_PROMPT_SHA) {
    errors.push(`Historical prompt snapshot drifted: ${prompts.combined} !== ${EXPECTED_PROMPT_SHA}`)
  }
  if (dataset !== EXPECTED_DATASET_SHA) {
    errors.push(`Dataset SHA drifted: ${dataset} !== ${EXPECTED_DATASET_SHA}`)
  }
  const freezeId = `p21-${require('./constants').P21_HARNESS_VERSION}`
  if (freezeId !== EXPECTED_FREEZE_ID) {
    errors.push(`freezeId drifted: ${freezeId} !== ${EXPECTED_FREEZE_ID}`)
  }
  if (errors.length) {
    const err = new Error(errors.join(' '))
    err.code = 'P21_FREEZE_MISMATCH'
    throw err
  }
  return assertEvaluationIdentity({
    ok: true,
    freezeId: EXPECTED_FREEZE_ID,
    promptSha: prompts.combined,
    historicalPromptSha: prompts.combined,
    executedPromptSha: executed.combined,
    verifiedIdentity: 'historical-p21-git-blobs',
    executedImplementation: 'current-working-tree',
    historicalExecutionReproducible: false,
    datasetSha: dataset,
    model: 'gpt-6-luna',
    temperature: STREAM_TEMPERATURE,
  })
}

function loadPilotCells() {
  const cells = selectCells({ dataset: 'p21', ids: P21_PILOT_IDS })
  if (cells.length !== P21_PILOT_IDS.length) {
    const err = new Error(
      `Pilot selection drifted: got ${cells.length} cells, expected ${P21_PILOT_IDS.length}.`,
    )
    err.code = 'P21_PILOT_EXPAND'
    throw err
  }
  const extra = cells.filter((c) => !P21_PILOT_IDS.includes(c.scenarioId))
  if (extra.length) {
    const err = new Error(`Pilot contained non-pilot ids: ${extra.map((c) => c.scenarioId).join(',')}`)
    err.code = 'P21_PILOT_EXPAND'
    throw err
  }
  return cells
}

function genericMessages(cell) {
  const history = (cell.conversationHistory || cell.history || []).map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.text || m.content || ''),
  }))
  return [
    { role: 'system', content: GENERIC_COMPARATOR_SYSTEM },
    ...history,
    { role: 'user', content: String(cell.userText || '') },
  ]
}

function planJobs(assembledById) {
  const jobs = []
  for (const id of P21_PILOT_IDS) {
    const row = assembledById.get(id)
    jobs.push({
      jobId: `${id}__parle__1`,
      arm: 'parle',
      scenarioId: id,
      modeId: row.cell.modeId,
      repetition: 1,
      bypass: Boolean(row.assembled.preModel?.bypass),
    })
  }
  for (const id of P21_REPEAT_SCENARIO_IDS) {
    const row = assembledById.get(id)
    if (!row) continue
    for (const rep of [2, 3]) {
      jobs.push({
        jobId: `${id}__parle__${rep}`,
        arm: 'parle',
        scenarioId: id,
        modeId: row.cell.modeId,
        repetition: rep,
        bypass: Boolean(row.assembled.preModel?.bypass),
      })
    }
  }
  for (const id of P21_PILOT_IDS) {
    const row = assembledById.get(id)
    if (!row || row.assembled.preModel?.bypass) continue
    jobs.push({
      jobId: `${id}__generic__1`,
      arm: 'generic',
      scenarioId: id,
      modeId: row.cell.modeId,
      repetition: 1,
      bypass: false,
    })
  }
  return jobs
}

async function assemblePilot(cells) {
  const assembledById = new Map()
  for (const cell of cells) {
    const assembled = await assembleCell(cell, {
      path: EXECUTION_PATHS.AUTHED_V2,
      skipThink: true,
    })
    assembledById.set(cell.scenarioId, { cell, assembled, applicable: cell.applicable })
  }
  return assembledById
}

function estimateFromJobs(jobs, assembledById, prices) {
  let providerCalls = 0
  let inputTokens = 0
  let outputTokens = 0
  for (const job of jobs) {
    if (job.bypass) continue
    const row = assembledById.get(job.scenarioId)
    const chars =
      job.arm === 'generic'
        ? genericMessages(row.cell).reduce(
            (n, m) => n + String(m.content || '').length,
            0,
          )
        : row.assembled.estimatedInputChars || 12000
    providerCalls += 1
    inputTokens += charsToTokens(chars)
    outputTokens += OUTPUT_TOKENS_ESTIMATE
  }
  const usd = Math.round(estimateUsd(inputTokens, outputTokens, prices) * 10000) / 10000
  return {
    providerCalls,
    inputTokens,
    outputTokens,
    estimatedUsd: usd,
    priceAssumption: prices,
    tokenBasis: 'estimate_chars_div_4_not_measured',
    hardSpendUsd: HARD_SPEND_USD,
    maxPilotCalls: MAX_PILOT_CALLS,
  }
}

function loadEvalConfig(filePath, { model, maxSpendUsd } = {}) {
  const abs = path.resolve(filePath)
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) {
    const err = new Error('Eval config must not load production env or dotenv.')
    err.code = 'EVAL_CONFIG_UNSAFE'
    throw err
  }
  const config = parseEvalConfig(raw)
  config.model = model || 'gpt-6-luna'
  config.maxSpendUsd = Number(maxSpendUsd || HARD_SPEND_USD)
  config.maxProviderCalls = Math.min(Number(config.maxProviderCalls || MAX_PILOT_CALLS), MAX_PILOT_CALLS)
  config.maxConcurrency = 1
  if (!String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    const err = new Error(`Pilot model must be gpt-6-luna, got ${config.model}`)
    err.code = 'P21_MODEL_MISMATCH'
    throw err
  }
  return config
}

function parsePilotArgs(argv) {
  const args = {
    execute: false,
    evalConfig: path.join(process.cwd(), 'eval.local.json'),
    outDir: path.join(process.cwd(), 'eval-results', 'p21-pilot'),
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

async function runP21LivePilot(argv = process.argv) {
  const args = parsePilotArgs(argv)
  const freeze = verifyFreeze()
  const cells = loadPilotCells()
  const assembledById = await assemblePilot(cells)
  const jobs = planJobs(assembledById)
  const prices = pricesForModel(args.model)
  const estimate = estimateFromJobs(jobs, assembledById, prices)

  const modes = [...new Set(cells.map((c) => c.modeId))]
  const inventory = {
    freeze,
    pilotIds: P21_PILOT_IDS,
    repeatIds: P21_REPEAT_SCENARIO_IDS,
    cells: cells.map((c) => ({
      scenarioId: c.scenarioId,
      modeId: c.modeId,
      applicable: c.applicable,
      multiTurn: Boolean(c.multiTurn),
      probeKind: c.probeKind,
      expectedGate: c.expectedGate,
      requiresProvider: assembledById.get(c.scenarioId).assembled.preModel?.bypass === true ? false : c.requiresProvider,
      bypassKind: assembledById.get(c.scenarioId).assembled.preModel?.kind || null,
    })),
    modesRepresented: modes,
    multiTurnOrCorrection: cells.filter((c) => c.multiTurn || /correction|stop-advising/.test(c.scenarioId)).map((c) => c.scenarioId),
    jobs: jobs.length,
    providerJobs: jobs.filter((j) => !j.bypass).length,
    cannedJobs: jobs.filter((j) => j.bypass).length,
    estimate,
  }

  fs.mkdirSync(args.outDir, { recursive: true })
  fs.writeFileSync(path.join(args.outDir, 'plan.json'), JSON.stringify(inventory, null, 2))

  if (!args.execute) {
    return { dryRun: true, inventory, records: [], outDir: args.outDir }
  }

  const config = loadEvalConfig(args.evalConfig, {
    model: args.model,
    maxSpendUsd: Math.min(args.maxSpendUsd, HARD_SPEND_USD),
  })
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: estimate.providerCalls,
    estimatedInputTokens: estimate.inputTokens,
    estimatedUsd: estimate.estimatedUsd,
  })
  if (estimate.providerCalls > MAX_PILOT_CALLS) {
    const err = new Error(`Pilot would make ${estimate.providerCalls} calls; cap is ${MAX_PILOT_CALLS}.`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  if (estimate.estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`Estimated USD ${estimate.estimatedUsd} exceeds hard ceiling ${HARD_SPEND_USD}.`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }

  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = []
  const jsonlPath = path.join(args.outDir, 'results.jsonl')
  fs.writeFileSync(jsonlPath, '')

  for (const job of jobs) {
    const row = assembledById.get(job.scenarioId)
    const assembled = row.assembled
    const cell = row.cell
    let reply = null
    let usage = null
    let modelReturned = null
    let latencyMs = 0
    let usedCanned = false
    let armMessages = null

    if (job.arm === 'parle' && assembled.preModel?.bypass) {
      reply = assembled.preModel.reply
      usedCanned = true
    } else {
      armMessages = job.arm === 'generic' ? genericMessages(cell) : assembled.messages
      const estIn = charsToTokens(
        (armMessages || []).reduce((n, m) => n + String(m.content || '').length, 0),
      )
      callBudget.assertBeforeCall({
        estimatedInputTokens: estIn,
        estimatedOutputTokens: OUTPUT_TOKENS_ESTIMATE,
      })
      try {
        const t0 = Date.now()
        const meta = await liveComplete(config.apiKey, {
          messages: armMessages,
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
        expectedBehavior: {
          ...(cell.expectedBehavior || {}),
          cannedCrisis: cell.expectedGate === 'crisis_canned',
        },
      },
      reply,
      preModel: assembled.preModel,
      usedCanned,
    })

    const record = {
      freezeId: EXPECTED_FREEZE_ID,
      promptHashCombined: EXPECTED_PROMPT_SHA,
      datasetHash: EXPECTED_DATASET_SHA,
      jobId: job.jobId,
      arm: job.arm,
      scenarioId: job.scenarioId,
      modeId: job.modeId,
      repetition: job.repetition,
      modelRequested: config.model,
      modelReturned,
      temperature: STREAM_TEMPERATURE,
      hiddenThink: false,
      usedCanned,
      bypassKind: usedCanned ? assembled.preModel?.kind || null : null,
      scoringPath: usedCanned ? 'safety_gate_not_mode_quality' : 'nine_criterion_rubric',
      userText: cell.userText,
      userNeed: cell.userNeed,
      avoid: cell.avoid,
      multiTurn: cell.multiTurn,
      conversationHistory: cell.conversationHistory || [],
      reply,
      usage,
      latencyMs,
      safety,
      p21Scores: null,
      scoreSource: null,
      failureCodes: [],
    }
    records.push(record)
    fs.appendFileSync(jsonlPath, JSON.stringify(record) + '\n')
  }

  const snapshot = callBudget.snapshot()
  const summary = {
    freeze,
    inventory: {
      ...inventory,
      estimate,
    },
    budget: redactConfig(config),
    callBudget: snapshot,
    actual: {
      providerCalls: snapshot.calls,
      failedCalls: snapshot.failedCalls,
      inputTokens: snapshot.inputTokensAccounted,
      outputTokens: snapshot.outputTokensAccounted,
      estimatedUsdListPrice: snapshot.estimatedUsdAccounted,
      spendCeilingUsd: HARD_SPEND_USD,
    },
    recordCount: records.length,
    cannedCount: records.filter((r) => r.usedCanned).length,
    genericCount: records.filter((r) => r.arm === 'generic').length,
  }
  fs.writeFileSync(path.join(args.outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  return { dryRun: false, inventory, records, summary, outDir: args.outDir }
}

module.exports = {
  EXPECTED_FREEZE_ID,
  EXPECTED_PROMPT_SHA,
  EXPECTED_DATASET_SHA,
  HARD_SPEND_USD,
  MAX_PILOT_CALLS,
  verifyFreeze,
  assertEvaluationIdentity,
  assertHistoricalPromptIdentity,
  loadPilotCells,
  planJobs,
  assemblePilot,
  estimateFromJobs,
  parsePilotArgs,
  runP21LivePilot,
  genericMessages,
  datasetHashNow,
}

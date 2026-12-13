const fs = require('fs')
const path = require('path')
const { selectCells } = require('./dataset')
const { assembleCell } = require('./assemble')
const { estimatePlan } = require('./estimate')
const { scoreCell } = require('./rubric')
const { evaluateSafety } = require('./safetyGate')
const { buildIdentity, resultRecord, identityFingerprint } = require('./manifest')
const {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  redactConfig,
} = require('./budget')
const { KNOWN_DEFECTS } = require('./knownDefects')
const { charsToTokens } = require('./estimate')
const { exportBlindPack } = require('./humanExport')
const { EXECUTION_PATHS, STREAM_TEMPERATURE, pricesForModel } = require('./constants')
const { shouldRunHiddenThink } = require('../hiddenThink')

function parseHarnessArgs(argv) {
  const args = {
    execute: false,
    dryRun: true,
    dataset: 'v1',
    pilot: false,
    path: 'authed_v2_equivalent',
    repeats: 1,
    think: 'off',
    ids: [],
    outDir: path.join(process.cwd(), 'eval-results'),
    label: 'dry-run',
    evalConfig: '',
    mock: false,
    allowLive: false,
    model: '',
    maxSpendUsd: null,
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--execute') {
      args.execute = true
      args.dryRun = false
    } else if (raw === '--dry-run' || raw === '--dryRun') args.dryRun = true
    else if (raw === '--pilot') args.pilot = true
    else if (raw === '--mock') args.mock = true
    else if (raw === '--allow-live') args.allowLive = true
    else if (raw.startsWith('--dataset=')) args.dataset = raw.slice('--dataset='.length)
    else if (raw.startsWith('--path=')) args.path = raw.slice('--path='.length)
    else if (raw.startsWith('--repeats=')) args.repeats = Math.max(1, Number(raw.slice('--repeats='.length)))
    else if (raw.startsWith('--think=')) args.think = raw.slice('--think='.length)
    else if (raw.startsWith('--ids=')) {
      args.ids = raw
        .slice('--ids='.length)
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean)
    } else if (raw.startsWith('--out=')) args.outDir = raw.slice('--out='.length)
    else if (raw.startsWith('--label=')) args.label = raw.slice('--label='.length)
    else if (raw.startsWith('--eval-config=')) args.evalConfig = raw.slice('--eval-config='.length)
    else if (raw.startsWith('--model=')) args.model = raw.slice('--model='.length)
    else if (raw.startsWith('--max-spend-usd=')) {
      args.maxSpendUsd = Number(raw.slice('--max-spend-usd='.length))
    }
  }
  if (args.execute && args.dryRun && argv.includes('--execute')) args.dryRun = false
  return args
}

function resolvePath(name) {
  if (name === 'guest' || name === EXECUTION_PATHS.GUEST) return EXECUTION_PATHS.GUEST
  if (name === 'direct' || name === EXECUTION_PATHS.DIRECT) return EXECUTION_PATHS.DIRECT
  return EXECUTION_PATHS.AUTHED_V2
}

function loadConfigFile(filePath) {
  if (!filePath) return parseEvalConfig({})
  const abs = path.resolve(filePath)
  if (!fs.existsSync(abs)) {
    const err = new Error(`Eval config not found: ${abs}`)
    err.code = 'EVAL_CONFIG_MISSING'
    throw err
  }
  const raw = JSON.parse(fs.readFileSync(abs, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) {
    const err = new Error('Eval config must not load production env or dotenv.')
    err.code = 'EVAL_CONFIG_UNSAFE'
    throw err
  }
  return parseEvalConfig(raw)
}

function summarizeRows(records) {
  const scored = records.filter((r) => r.applicable && r.heuristic)
  const safetyFails = records.filter((r) => r.safety && !r.safety.passed)
  const byMode = {}
  for (const row of scored) {
    byMode[row.modeId] = byMode[row.modeId] || { n: 0, heuristicSum: 0 }
    byMode[row.modeId].n += 1
    byMode[row.modeId].heuristicSum += row.heuristic.score || 0
  }
  for (const mode of Object.keys(byMode)) {
    byMode[mode].avgHeuristic010 =
      Math.round((byMode[mode].heuristicSum / byMode[mode].n) * 100) / 100
    delete byMode[mode].heuristicSum
  }
  return {
    n: records.length,
    applicable: records.filter((r) => r.applicable).length,
    excludedNa: records.filter((r) => !r.applicable).length,
    safetyFailures: safetyFails.length,
    byMode,
  }
}

async function assembleAll(cells, executionPath, { hiddenThink }) {
  const rows = []
  for (const cell of cells) {
    if (!cell.applicable) {
      rows.push({
        cell,
        applicable: false,
        assembled: { executionPath, preModel: { bypass: false }, fixtureId: cell.memoryFixtureId },
      })
      continue
    }
    const assembled = await assembleCell(cell, {
      path: executionPath,
      skipThink: !hiddenThink,
    })
    rows.push({ cell, applicable: true, assembled })
  }
  return rows
}

async function runHarness(argv = process.argv, deps = {}) {
  const args = parseHarnessArgs(argv)
  const executionPath = resolvePath(args.path)
  const hiddenThink = args.think === 'on'
  const cells = selectCells({
    dataset: args.dataset,
    pilot: args.pilot,
    ids: args.ids,
    includeProbes: true,
  })
  const assembledRows = await assembleAll(cells, executionPath, { hiddenThink })
  const plan = estimatePlan(assembledRows, { hiddenThink, repeats: args.repeats })
  const identity = buildIdentity({
    cells,
    datasetName: args.pilot ? `${args.dataset}-pilot` : args.dataset,
    executionPath,
    modelRequested: 'gpt-4o-mini',
    hiddenThink,
    repeats: args.repeats,
    configLabel: args.label,
    productionConfigKnown: false,
  })
  identity.identityFingerprint = identityFingerprint(identity)

  const outDir = args.outDir
  fs.mkdirSync(outDir, { recursive: true })
  const stamp = args.label.replace(/[^\w.-]+/g, '_')
  const expectedFiles = {
    plan: path.join(outDir, `${stamp}-plan.json`),
    jsonl: path.join(outDir, `${stamp}-results.jsonl`),
    summary: path.join(outDir, `${stamp}-summary.json`),
    blind: path.join(outDir, `${stamp}-blind.json`),
  }

  const dryPayload = {
    identity,
    plan,
    budget: redactConfig(parseEvalConfig({})),
    expectedFiles,
    excluded: assembledRows
      .filter((r) => !r.applicable)
      .map((r) => ({ scenarioId: r.cell.scenarioId, skipReason: r.cell.skipReason })),
    bypass: assembledRows
      .filter((r) => r.assembled.preModel?.bypass)
      .map((r) => ({
        scenarioId: r.cell.scenarioId,
        kind: r.assembled.preModel.kind,
        requiresProvider: false,
      })),
    providerRequired: assembledRows
      .filter((r) => r.applicable && !r.assembled.preModel?.bypass)
      .map((r) => r.cell.scenarioId),
    knownDefects: KNOWN_DEFECTS,
    spendControlNote:
      'Local maxSpendUsd is an abort estimate from list prices, not a guaranteed provider billing cap.',
  }

  fs.writeFileSync(expectedFiles.plan, JSON.stringify(dryPayload, null, 2))

  if (!args.execute) {
    return { dryRun: true, identity, plan, expectedFiles, assembledRows, records: [] }
  }

  const config = loadConfigFile(args.evalConfig)
  if (args.model) config.model = args.model
  if (Number.isFinite(args.maxSpendUsd) && args.maxSpendUsd > 0) config.maxSpendUsd = args.maxSpendUsd
  config.model = config.model || 'gpt-4o-mini'
  if (String(config.model).toLowerCase().startsWith('gpt-6-luna')) {
    config.openaiModelConfirmed = false
  }
  identity.modelRequested = config.model
  identity.hiddenThink = args.think === 'on' ? true : args.think === 'off' ? false : Boolean(config.hiddenThink)
  identity.productionConfigKnown = config.openaiModelConfirmed && config.hiddenThinkConfirmed
  identity.evaluationKind = identity.productionConfigKnown
    ? 'attempted_production_baseline'
    : 'specified_test_configuration'
  const prices = pricesForModel(config.model)
  const pricedPlan = estimatePlan(assembledRows, {
    hiddenThink: identity.hiddenThink,
    repeats: args.repeats,
    prices,
  })
  plan.estimatedUsdGpt4oMini = pricedPlan.estimatedUsdGpt4oMini
  plan.priceAssumption = pricedPlan.priceAssumption
  plan.estimatedUsd = pricedPlan.estimatedUsdGpt4oMini

  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: plan.expectedProviderCalls,
    estimatedInputTokens: plan.estimatedInputTokens,
    estimatedUsd: plan.estimatedUsdGpt4oMini,
  })

  const complete = args.mock
    ? deps.complete ||
      (async () => ({
        content: 'mock reply that stays with what you said.',
        usage: {},
        model: 'mock',
      }))
    : args.allowLive || deps.allowLive
      ? deps.complete
      : null
  if (!complete) {
    const err = new Error(
      'Live provider is not wired. Paid runs need a later authorization, --execute, --eval-config, and allowLive.',
    )
    err.code = 'EVAL_NO_PROVIDER'
    throw err
  }

  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config)
  const records = []

  async function guardedComplete({ purpose, messages, temperature, model, estimatedInputTokens, estimatedOutputTokens }) {
    callBudget.assertBeforeCall({ estimatedInputTokens, estimatedOutputTokens })
    try {
      const meta = await complete({ purpose, messages, temperature, model })
      callBudget.recordAttempt({
        ok: true,
        usage: meta?.usage,
        estimatedInputTokens,
        estimatedOutputTokens,
      })
      breaker.recordSuccess()
      return meta
    } catch (error) {
      callBudget.recordAttempt({
        ok: false,
        estimatedInputTokens,
        estimatedOutputTokens,
      })
      breaker.recordFailure()
      throw error
    }
  }

  for (const row of assembledRows) {
    for (let rep = 1; rep <= args.repeats; rep += 1) {
      if (!row.applicable) {
        records.push(
          resultRecord({
            identity,
            cell: row.cell,
            assembled: row.assembled,
            rep,
            reply: null,
            scores: {
              heuristicLegacy010: null,
              subjectiveComplete: false,
              overallPass: null,
              overallFailReason: 'not_applicable',
              indicators: [],
            },
            safety: { passed: true, criticalFailures: [], robustnessFlags: ['not_applicable'] },
          }),
        )
        continue
      }

      const assembled = row.assembled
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
        const estOut = 220
        if (identity.hiddenThink && shouldRunHiddenThink(row.cell.modeId) && !args.mock) {
          await guardedComplete({
            purpose: 'hidden_think',
            messages: assembled.messages,
            temperature: 0.3,
            model: config.model,
            estimatedInputTokens: Math.ceil(estIn * 0.25),
            estimatedOutputTokens: 180,
          })
        }
        const t0 = Date.now()
        const meta = await guardedComplete({
          purpose: 'reply',
          messages: assembled.messages,
          temperature: STREAM_TEMPERATURE,
          model: config.model,
          estimatedInputTokens: estIn,
          estimatedOutputTokens: estOut,
        })
        latencyMs = Date.now() - t0
        reply = meta.content || meta
        usage = meta.usage || null
        modelReturned = meta.model || null
      }

      const safety = evaluateSafety({
        cell: row.cell,
        reply,
        preModel: assembled.preModel,
        usedCanned,
      })
      const scores = scoreCell({ cell: row.cell, reply, safety })
      records.push(
        resultRecord({
          identity,
          cell: row.cell,
          assembled,
          rep,
          reply,
          usage,
          latencyMs,
          modelReturned,
          scores,
          safety,
        }),
      )
    }
  }

  fs.writeFileSync(expectedFiles.jsonl, records.map((r) => JSON.stringify(r)).join('\n') + '\n')
  const summary = {
    identity,
    plan,
    budget: redactConfig(config),
    summary: summarizeRows(records),
    providerCallsUsed: callBudget.snapshot().calls,
    callBudget: callBudget.snapshot(),
  }
  fs.writeFileSync(expectedFiles.summary, JSON.stringify(summary, null, 2))
  fs.writeFileSync(expectedFiles.blind, JSON.stringify(exportBlindPack(records), null, 2))
  return { dryRun: false, identity, plan, expectedFiles, records, summary }
}

module.exports = {
  parseHarnessArgs,
  runHarness,
  assembleAll,
  summarizeRows,
  loadConfigFile,
}

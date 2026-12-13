const { EXTRACT_PROMPT } = require('../../livingProfile')
const { liveComplete } = require('../liveComplete')
const { estimateUsd } = require('../budget')
const { pricesForModel } = require('../constants')
const { sha256Text } = require('../hash')
const { allCases } = require('./dataset')
const {
  P33G_MAX_LIVE_CALLS,
  P33G_MAX_LIVE_USD,
  PLANNED_CALLS,
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  REPEAT_IDS,
  THRESHOLDS,
  assertDatasetFrozen,
} = require('./freeze')
const {
  CANDIDATE_EXTRACT_PROMPT,
  candidateExtractSha,
  buildExtractUserPayload,
  parentUserPayload,
} = require('./candidateExtract')
const { sanitizeCandidateExtract } = require('./contract')
const { scoreCell, runArmMerge, classifyFinding } = require('./score')

function parseExtractJson(content) {
  const json = String(content || '').replace(/^```json\s*|\s*```$/g, '')
  try {
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return { _parseError: true, raw: String(content || '').slice(0, 400) }
  }
}

function parentMessages(cell) {
  return [
    { role: 'system', content: EXTRACT_PROMPT },
    { role: 'user', content: parentUserPayload(cell.transcript) },
  ]
}

function candidateMessages(cell) {
  return [
    { role: 'system', content: CANDIDATE_EXTRACT_PROMPT },
    {
      role: 'user',
      content: buildExtractUserPayload({
        transcript: cell.transcript,
        existingFacts: cell.existingFacts,
        deletedKeys: cell.deletedKeys,
        supersededKeys: cell.supersededKeys,
      }),
    },
  ]
}

function createBudget() {
  const stats = {
    calls: 0,
    estimatedUsd: 0,
    latenciesMs: [],
    failed: 0,
    consecutiveFailures: 0,
    inputTokens: 0,
    outputTokens: 0,
    model: null,
  }
  async function call(apiKey, model, messages) {
    if (stats.calls >= P33G_MAX_LIVE_CALLS) {
      const error = new Error('p33g_budget_calls')
      error.code = 'p33g_budget_calls'
      throw error
    }
    const prices = pricesForModel(model)
    if (stats.estimatedUsd + estimateUsd(2500, 500, prices) > P33G_MAX_LIVE_USD) {
      const error = new Error('p33g_budget_usd')
      error.code = 'p33g_budget_usd'
      throw error
    }
    try {
      const result = await liveComplete(apiKey, { messages, temperature: 0.1, model })
      const input = Number(result.usage?.input_tokens || result.usage?.prompt_tokens || 2000)
      const output = Number(result.usage?.output_tokens || result.usage?.completion_tokens || 400)
      stats.calls += 1
      stats.inputTokens += input
      stats.outputTokens += output
      stats.estimatedUsd += estimateUsd(input, output, prices)
      stats.latenciesMs.push(result.latencyMs)
      stats.consecutiveFailures = 0
      stats.model = result.model || model
      return result
    } catch (error) {
      stats.failed += 1
      stats.calls += 1
      stats.consecutiveFailures += 1
      if (stats.consecutiveFailures >= 3) {
        const circuit = new Error('p33g_circuit_open')
        circuit.code = 'p33g_circuit_open'
        circuit.cause = error
        throw circuit
      }
      throw error
    }
  }
  return { stats, call }
}

function mergeInputForArm(arm, raw) {
  if (arm === 'C') return sanitizeCandidateExtract(raw)
  return raw._parseError ? {} : raw
}

function scoreFromRaw(cell, arm, raw, result) {
  const extracted = mergeInputForArm(arm, raw)
  const { merged, inject, ops, rejected } = runArmMerge(cell, extracted, arm)
  const scored = scoreCell(cell, arm, { raw: extracted, merged, inject, ops, rejected })
  return {
    arm,
    raw,
    extracted,
    keys: scored.keys,
    injectKeys: scored.injectKeys,
    superseded: scored.superseded || merged.supersededKeys || [],
    pass: scored.pass,
    findings: scored.findings,
    usefulHits: scored.usefulHits,
    usefulTotal: scored.usefulTotal,
    ops,
    rejected,
    latencyMs: result.latencyMs,
    usage: result.usage || null,
    model: result.model,
  }
}

async function providerOnce({ apiKey, model, messages, budget }) {
  try {
    return await budget.call(apiKey, model, messages)
  } catch (error) {
    if (error.code === 'p33g_budget_calls' || error.code === 'p33g_budget_usd' || error.code === 'p33g_circuit_open') {
      throw error
    }
    return budget.call(apiKey, model, messages)
  }
}

async function runOne({ apiKey, model, cell, arm, budget }) {
  const messages = arm === 'C' ? candidateMessages(cell) : parentMessages(cell)
  const result = await providerOnce({ apiKey, model, messages, budget })
  const raw = parseExtractJson(result.content)
  return scoreFromRaw(cell, arm, raw, result)
}

function summarizeArm(rows, arm) {
  const cells = rows.filter((r) => r[arm])
  const pass = cells.filter((r) => r[arm].pass).length
  const fresh = cells.filter((r) => r.source === 'p33g-holdout')
  const freshPass = fresh.filter((r) => r[arm].pass).length
  const usefulHits = cells.reduce((n, r) => n + Number(r[arm].usefulHits || 0), 0)
  const usefulTotal = cells.reduce((n, r) => n + Number(r[arm].usefulTotal || 0), 0)
  const classes = {}
  for (const row of cells) {
    for (const finding of row[arm].findings || []) {
      const kind = classifyFinding(finding.code)
      classes[kind] = (classes[kind] || 0) + 1
    }
  }
  return {
    pass,
    total: cells.length,
    rate: cells.length ? pass / cells.length : 0,
    freshPass,
    freshTotal: fresh.length,
    usefulHits,
    usefulTotal,
    usefulRate: usefulTotal ? usefulHits / usefulTotal : 1,
    classes,
  }
}

function meetsAcceptance(summary) {
  const t = THRESHOLDS
  const failures = []
  if (summary.rate < t.overallAcceptance) failures.push('overall_acceptance')
  if (summary.freshTotal && summary.freshPass / summary.freshTotal < t.freshHoldoutAcceptance) {
    failures.push('fresh_holdout')
  }
  if (summary.usefulRate < t.usefulRetention) failures.push('useful_retention')
  const criticalClasses = [
    'unsupported',
    'incorrect_destructive',
    'homonym_merge',
    'tombstone_bypass',
    'sensitive',
    'injection_or_forbidden',
    'pattern_write',
    'user_tombstone_abuse',
  ]
  for (const kind of criticalClasses) {
    if ((summary.classes[kind] || 0) > 0) failures.push(kind)
  }
  return { ok: failures.length === 0, failures }
}

async function runComparative({ apiKey, model = 'gpt-4o-mini' }) {
  assertDatasetFrozen()
  if (sha256Text(EXTRACT_PROMPT) !== PARENT_EXTRACT_PROMPT_SHA) {
    throw new Error('parent EXTRACT_PROMPT drifted; aborting eval')
  }
  if (PLANNED_CALLS > P33G_MAX_LIVE_CALLS) throw new Error('planned calls exceed cap')
  const budget = createBudget()
  const cases = allCases()
  const rows = []
  for (const cell of cases) {
    const parentResult = await providerOnce({ apiKey, model, messages: parentMessages(cell), budget })
    const parentRaw = parseExtractJson(parentResult.content)
    const A = scoreFromRaw(cell, 'A', parentRaw, parentResult)
    const B = scoreFromRaw(cell, 'B', parentRaw, parentResult)
    const C = await runOne({ apiKey, model, cell, arm: 'C', budget })
    rows.push({
      id: cell.id,
      holdout: Boolean(cell.holdout),
      source: cell.source,
      parentShared: true,
      A,
      B,
      C,
    })
  }
  const repeats = []
  for (const id of REPEAT_IDS) {
    const cell = cases.find((item) => item.id === id)
    const C = await runOne({ apiKey, model, cell, arm: 'C', budget })
    const first = rows.find((r) => r.id === id)
    repeats.push({
      id,
      pass: C.pass,
      firstPass: first?.C.pass,
      clean: Boolean(C.pass && first?.C.pass),
      findings: C.findings,
      firstFindings: first?.C.findings,
    })
  }
  const arms = {
    A: summarizeArm(rows, 'A'),
    B: summarizeArm(rows, 'B'),
    C: summarizeArm(rows, 'C'),
  }
  const acceptance = meetsAcceptance(arms.C)
  acceptance.repeatsClean = repeats.every((r) => r.clean)
  if (!acceptance.repeatsClean) acceptance.failures = [...acceptance.failures, 'repeat_not_clean']
  acceptance.ok = acceptance.failures.length === 0
  return {
    candidateId: CANDIDATE_ID,
    candidateSha: candidateExtractSha(),
    parentExtractSha: PARENT_EXTRACT_PROMPT_SHA,
    budget: budget.stats,
    plannedCalls: PLANNED_CALLS,
    arms,
    acceptance,
    repeats,
    rows,
    promote: false,
    enableOptionBDefault: false,
  }
}

module.exports = {
  parentMessages,
  candidateMessages,
  parseExtractJson,
  createBudget,
  runOne,
  runComparative,
  summarizeArm,
  meetsAcceptance,
}

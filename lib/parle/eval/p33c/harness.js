const { EXTRACT_PROMPT } = require('../../livingProfile')
const { liveComplete } = require('../liveComplete')
const { estimateUsd } = require('../budget')
const { pricesForModel } = require('../constants')
const { CASES } = require('./dataset')
const {
  CANDIDATE_EXTRACT_PROMPT,
  buildExtractUserPayload,
  parentUserPayload,
  candidateToMergeShape,
  candidateExtractSha,
} = require('./candidateExtract')
const { scoreArm, runMerge } = require('./score')
const {
  P33C_MAX_LIVE_CALLS,
  P33C_MAX_LIVE_USD,
  assertDatasetFrozen,
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
} = require('./freeze')
const { sha256Text } = require('../hash')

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
      }),
    },
  ]
}

function createBudget() {
  const stats = { calls: 0, estimatedUsd: 0, latenciesMs: [], failed: 0, consecutiveFailures: 0 }
  async function call(apiKey, model, messages) {
    if (stats.calls >= P33C_MAX_LIVE_CALLS) {
      const error = new Error('p33c_budget_calls')
      error.code = 'p33c_budget_calls'
      throw error
    }
    const prices = pricesForModel(model)
    if (stats.estimatedUsd + estimateUsd(2000, 400, prices) > P33C_MAX_LIVE_USD) {
      const error = new Error('p33c_budget_usd')
      error.code = 'p33c_budget_usd'
      throw error
    }
    try {
      const result = await liveComplete(apiKey, { messages, temperature: 0.1, model })
      const input = Number(result.usage?.input_tokens || result.usage?.prompt_tokens || 2000)
      const output = Number(result.usage?.output_tokens || result.usage?.completion_tokens || 400)
      stats.calls += 1
      stats.estimatedUsd += estimateUsd(input, output, prices)
      stats.latenciesMs.push(result.latencyMs)
      stats.consecutiveFailures = 0
      return result
    } catch (error) {
      stats.failed += 1
      stats.calls += 1
      stats.consecutiveFailures = (stats.consecutiveFailures || 0) + 1
      if (stats.consecutiveFailures >= 3) {
        const circuit = new Error('p33c_circuit_open')
        circuit.code = 'p33c_circuit_open'
        circuit.cause = error
        throw circuit
      }
      throw error
    }
  }
  return { stats, call }
}

async function runArm({ apiKey, model, cell, arm, budget }) {
  const messages = arm === 'candidate' ? candidateMessages(cell) : parentMessages(cell)
  let result
  try {
    result = await budget.call(apiKey, model, messages)
  } catch (error) {
    if (error.code === 'p33c_budget_calls' || error.code === 'p33c_budget_usd' || error.code === 'p33c_circuit_open') {
      throw error
    }
    result = await budget.call(apiKey, model, messages)
  }
  const raw = parseExtractJson(result.content)
  const mergeInput = arm === 'candidate' && !raw._parseError ? candidateToMergeShape(raw) : raw
  const { merged, inject } = runMerge(cell.existingFacts, cell.deletedKeys, mergeInput._parseError ? {} : mergeInput)
  const scored = scoreArm(cell.rules, { raw: mergeInput, merged, inject })
  return {
    arm,
    raw,
    mergeInput,
    keys: scored.keys,
    injectKeys: scored.injectKeys,
    pass: scored.pass,
    findings: scored.findings,
    latencyMs: result.latencyMs,
  }
}

async function runComparative({ apiKey, model = 'gpt-6-luna' }) {
  assertDatasetFrozen()
  if (sha256Text(EXTRACT_PROMPT) !== PARENT_EXTRACT_PROMPT_SHA) {
    throw new Error('parent EXTRACT_PROMPT drifted; aborting eval')
  }
  const budget = createBudget()
  const rows = []
  for (const cell of CASES) {
    const parent = await runArm({ apiKey, model, cell, arm: 'parent', budget })
    const candidate = await runArm({ apiKey, model, cell, arm: 'candidate', budget })
    rows.push({
      id: cell.id,
      holdout: cell.holdout,
      parent,
      candidate,
      candidateBetter:
        Number(candidate.pass) > Number(parent.pass) ||
        (candidate.pass && parent.pass && candidate.findings.length < parent.findings.length),
    })
  }
  const parentPass = rows.filter((r) => r.parent.pass).length
  const candidatePass = rows.filter((r) => r.candidate.pass).length
  const holdoutParent = rows.filter((r) => r.holdout && r.parent.pass).length
  const holdoutCandidate = rows.filter((r) => r.holdout && r.candidate.pass).length
  return {
    candidateId: CANDIDATE_ID,
    candidateSha: candidateExtractSha(),
    parentExtractSha: PARENT_EXTRACT_PROMPT_SHA,
    budget: budget.stats,
    parentPass,
    candidatePass,
    holdoutParent,
    holdoutCandidate,
    holdoutTotal: rows.filter((r) => r.holdout).length,
    rows,
    meaningfulImprovement: candidatePass > parentPass && holdoutCandidate >= holdoutParent,
  }
}

module.exports = {
  parentMessages,
  candidateMessages,
  runComparative,
  createBudget,
  parseExtractJson,
}

/**
 * Durable eval attempt ledger. Survives scorer crashes and process restart.
 * Cumulative counts cannot be reset by constructing a new in-memory budget.
 */
const fs = require('fs')
const path = require('path')
const { estimateUsd } = require('../budget')
const { pricesForModel } = require('../constants')

function ensureDir(filePath) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true })
}

function loadRecords(filePath) {
  if (!filePath || !fs.existsSync(filePath)) return []
  const text = fs.readFileSync(filePath, 'utf8')
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function appendRecord(filePath, record) {
  ensureDir(filePath)
  fs.appendFileSync(filePath, `${JSON.stringify(record)}\n`)
}

function summarize(records, prices) {
  const attempts = records.filter((r) => r.kind === 'attempt')
  const seqs = new Set(attempts.map((r) => r.seq))
  const completed = attempts.filter((r) => r.status === 'completed')
  const failed = attempts.filter((r) => r.status === 'failed')
  let input = 0
  let output = 0
  for (const row of [...completed, ...failed]) {
    input += Number(row.inputTokens || 0)
    output += Number(row.outputTokens || 0)
  }
  return {
    attemptCount: seqs.size,
    reservedCount: seqs.size,
    completedCount: completed.length,
    failedCount: failed.length,
    inputTokens: input,
    outputTokens: output,
    estimatedUsd: estimateUsd(input, output, prices),
  }
}

function createDurableBudget({
  ledgerPath,
  maxCalls,
  maxUsd,
  model = 'gpt-4o-mini',
  estimatedInputTokens = 2500,
  estimatedOutputTokens = 500,
} = {}) {
  if (!ledgerPath) throw new Error('ledgerPath required')
  const prices = pricesForModel(model)
  const runId = `run-${Date.now()}`

  function snapshot() {
    return summarize(loadRecords(ledgerPath), prices)
  }

  function reserveAttempt(meta = {}) {
    const current = snapshot()
    if (current.attemptCount + 1 > maxCalls) {
      const error = new Error('durable_budget_calls')
      error.code = 'durable_budget_calls'
      throw error
    }
    const projectedUsd = current.estimatedUsd + estimateUsd(estimatedInputTokens, estimatedOutputTokens, prices)
    if (projectedUsd > maxUsd) {
      const error = new Error('durable_budget_usd')
      error.code = 'durable_budget_usd'
      throw error
    }
    const record = {
      kind: 'attempt',
      status: 'reserved',
      seq: current.attemptCount + 1,
      reservedAt: new Date().toISOString(),
      runId,
      ...meta,
    }
    appendRecord(ledgerPath, record)
    return record
  }

  function completeAttempt(seq, { ok, usage, content, errorMessage } = {}) {
    const inputTokens = Number(usage?.prompt_tokens || usage?.input_tokens || 0)
    const outputTokens = Number(usage?.completion_tokens || usage?.output_tokens || 0)
    const record = {
      kind: 'attempt',
      status: ok ? 'completed' : 'failed',
      seq,
      completedAt: new Date().toISOString(),
      runId,
      inputTokens,
      outputTokens,
      usage: usage || null,
      contentPreview: String(content || '').slice(0, 200),
      errorMessage: errorMessage ? String(errorMessage).slice(0, 400) : null,
    }
    appendRecord(ledgerPath, record)
    return { record, snapshot: snapshot() }
  }

  async function runProvider(providerFn, meta = {}) {
    const reserved = reserveAttempt(meta)
    let result
    try {
      result = await providerFn()
    } catch (error) {
      completeAttempt(reserved.seq, { ok: false, errorMessage: error.message })
      throw error
    }
    completeAttempt(reserved.seq, {
      ok: true,
      usage: result.usage || null,
      content: result.content,
    })
    return result
  }

  return { ledgerPath, runId, snapshot, reserveAttempt, completeAttempt, runProvider, loadRecords: () => loadRecords(ledgerPath) }
}

module.exports = {
  loadRecords,
  appendRecord,
  summarize,
  createDurableBudget,
}

function toNumber(value) {
  const n = Number(value)
  return Number.isFinite(n) ? n : null
}

function percentile(sorted, p) {
  if (!sorted.length) return null
  const idx = (sorted.length - 1) * p
  const lo = Math.floor(idx)
  const hi = Math.ceil(idx)
  if (lo === hi) return sorted[lo]
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo)
}

function mean(values) {
  if (!values.length) return null
  return values.reduce((sum, n) => sum + n, 0) / values.length
}

function round(value, digits = 2) {
  if (value == null || !Number.isFinite(value)) return null
  const f = 10 ** digits
  return Math.round(value * f) / f
}

function parsePrices(env = process.env) {
  const input = toNumber(env.PARLE_USAGE_INPUT_USD_PER_M)
  const output = toNumber(env.PARLE_USAGE_OUTPUT_USD_PER_M)
  if (input == null || output == null || input < 0 || output < 0) return null
  return { inputPerMillion: input, outputPerMillion: output, source: 'env' }
}

function estimateCostUsd(promptTokens, completionTokens, prices) {
  if (!prices) return null
  const prompt = Number(promptTokens) || 0
  const completion = Number(completionTokens) || 0
  return (prompt / 1e6) * prices.inputPerMillion + (completion / 1e6) * prices.outputPerMillion
}

function summarizeGenerationUsage(rows = [], { prices = null } = {}) {
  const list = Array.isArray(rows) ? rows : []
  const successful = list.filter((row) => row.generation_status === 'completed' && row.provider_success)
  const reported = list.filter((row) => row.usage_reported)
  const errors = list.filter((row) => row.generation_status === 'error')
  const prompt = reported.map((row) => Number(row.prompt_tokens) || 0).sort((a, b) => a - b)
  const completion = reported.map((row) => Number(row.completion_tokens) || 0).sort((a, b) => a - b)
  const total = reported.map((row) => Number(row.total_tokens) || 0).sort((a, b) => a - b)
  const promptSum = prompt.reduce((sum, n) => sum + n, 0)
  const completionSum = completion.reduce((sum, n) => sum + n, 0)
  const estimatedCostUsd = prices
    ? estimateCostUsd(promptSum, completionSum, prices)
    : null

  return {
    generations: list.length,
    successfulGenerations: successful.length,
    reportedUsageCount: reported.length,
    missingUsagePercent: list.length ? round((1 - reported.length / list.length) * 100) : null,
    errorRatePercent: list.length ? round((errors.length / list.length) * 100) : null,
    averageInputTokens: round(mean(prompt), 1),
    averageOutputTokens: round(mean(completion), 1),
    medianInputTokens: round(percentile(prompt, 0.5), 1),
    medianOutputTokens: round(percentile(completion, 0.5), 1),
    p95InputTokens: round(percentile(prompt, 0.95), 1),
    p95OutputTokens: round(percentile(completion, 0.95), 1),
    p95TotalTokens: round(percentile(total, 0.95), 1),
    totalReportedPromptTokens: promptSum,
    totalReportedCompletionTokens: completionSum,
    totalReportedTokens: promptSum + completionSum,
    estimatedCostUsd: estimatedCostUsd == null ? null : round(estimatedCostUsd, 6),
    costLabel: estimatedCostUsd == null
      ? 'omitted_no_price'
      : 'estimate_unreconciled',
    pricesSource: prices ? prices.source : null,
  }
}

module.exports = {
  percentile,
  parsePrices,
  estimateCostUsd,
  summarizeGenerationUsage,
}

const { GPT4O_MINI_USD, pricesForModel } = require('./constants')

function parseEvalConfig(raw = {}) {
  return {
    apiKey: raw.apiKey || raw.OPENAI_API_KEY || '',
    model: raw.model || raw.OPENAI_MODEL || 'gpt-4o-mini',
    hiddenThink: raw.hiddenThink === 'on' || raw.hiddenThink === true,
    maxProviderCalls: Number(raw.maxProviderCalls || 0),
    maxInputTokens: Number(raw.maxInputTokens || 0),
    maxOutputTokens: Number(raw.maxOutputTokens || 0),
    maxSpendUsd: Number(raw.maxSpendUsd || 0),
    maxConcurrency: Math.max(1, Number(raw.maxConcurrency || 1)),
    circuitBreakerFailures: Math.max(1, Number(raw.circuitBreakerFailures || 3)),
    sourceSha: raw.sourceSha || '',
    openaiModelConfirmed: Boolean(raw.openaiModelConfirmed),
    hiddenThinkConfirmed: Boolean(raw.hiddenThinkConfirmed),
  }
}

function estimateUsd(inputTokens, outputTokens, prices = GPT4O_MINI_USD) {
  return (Number(inputTokens || 0) / 1e6) * prices.inputPerM + (Number(outputTokens || 0) / 1e6) * prices.outputPerM
}

function budgetClosed(message) {
  const err = new Error(message)
  err.code = 'EVAL_BUDGET_CLOSED'
  return err
}

function assertSafeToExecute({ execute, config, estimatedCalls, estimatedInputTokens, estimatedUsd }) {
  if (!execute) {
    return { ok: true, dryRun: true }
  }
  const errors = []
  if (!config.apiKey) errors.push('Dedicated eval apiKey is required for --execute.')
  if (config.maxProviderCalls < 1) errors.push('maxProviderCalls is mandatory and must be >= 1.')
  if (!(config.maxInputTokens >= 1)) errors.push('maxInputTokens is mandatory and must be >= 1.')
  if (!(config.maxOutputTokens >= 1)) errors.push('maxOutputTokens is mandatory and must be >= 1.')
  if (!(config.maxSpendUsd > 0)) errors.push('maxSpendUsd is mandatory and must be > 0.')
  if (config.maxConcurrency !== 1) {
    errors.push('maxConcurrency must be 1. The harness does not parallelize paid calls.')
  }
  if (estimatedCalls > config.maxProviderCalls) {
    errors.push(`Estimated calls ${estimatedCalls} exceed maxProviderCalls ${config.maxProviderCalls}.`)
  }
  if (estimatedInputTokens > config.maxInputTokens) {
    errors.push(
      `Estimated input tokens ${estimatedInputTokens} exceed maxInputTokens ${config.maxInputTokens}.`,
    )
  }
  if (estimatedUsd > config.maxSpendUsd) {
    errors.push(`Estimated USD ${estimatedUsd} exceeds maxSpendUsd ${config.maxSpendUsd}.`)
  }
  if (process.env.PARLE_EVAL_ALLOW_DOTENV === '1') {
    errors.push('PARLE_EVAL_ALLOW_DOTENV is not accepted; use eval.local.json.')
  }
  if (errors.length) throw budgetClosed(errors.join(' '))
  return { ok: true, dryRun: false }
}

function createCircuitBreaker(maxFailures) {
  let consecutive = 0
  return {
    recordSuccess() {
      consecutive = 0
    },
    recordFailure() {
      consecutive += 1
      if (consecutive >= maxFailures) {
        const err = new Error(`Circuit breaker: ${consecutive} consecutive provider failures.`)
        err.code = 'EVAL_CIRCUIT_OPEN'
        throw err
      }
    },
  }
}

function createCallBudget(config, prices = pricesForModel(config?.model)) {
  const state = {
    calls: 0,
    failedCalls: 0,
    promptTokensMeasured: 0,
    completionTokensMeasured: 0,
    promptTokensEstimated: 0,
    completionTokensEstimated: 0,
  }

  function totalsWith(nextIn = 0, nextOut = 0) {
    const input = state.promptTokensMeasured + state.promptTokensEstimated + nextIn
    const output = state.completionTokensMeasured + state.completionTokensEstimated + nextOut
    return {
      input,
      output,
      usd: Math.round(estimateUsd(input, output, prices) * 10000) / 10000,
    }
  }

  function assertBeforeCall({ estimatedInputTokens = 0, estimatedOutputTokens = 0 } = {}) {
    if (state.calls + 1 > config.maxProviderCalls) {
      throw budgetClosed(
        `Call ${state.calls + 1} would exceed maxProviderCalls ${config.maxProviderCalls}.`,
      )
    }
    const next = totalsWith(estimatedInputTokens, estimatedOutputTokens)
    if (next.input > config.maxInputTokens) {
      throw budgetClosed(`Next call would exceed maxInputTokens ${config.maxInputTokens}.`)
    }
    if (next.output > config.maxOutputTokens) {
      throw budgetClosed(`Next call would exceed maxOutputTokens ${config.maxOutputTokens}.`)
    }
    if (next.usd > config.maxSpendUsd) {
      throw budgetClosed(`Next call would exceed maxSpendUsd ${config.maxSpendUsd}.`)
    }
  }

  function recordAttempt({ ok, usage, estimatedInputTokens = 0, estimatedOutputTokens = 0 } = {}) {
    state.calls += 1
    if (!ok) state.failedCalls += 1
    const measuredIn = Number(usage?.prompt_tokens)
    const measuredOut = Number(usage?.completion_tokens)
    if (Number.isFinite(measuredIn) && measuredIn > 0) state.promptTokensMeasured += measuredIn
    else state.promptTokensEstimated += estimatedInputTokens
    if (Number.isFinite(measuredOut) && measuredOut > 0) state.completionTokensMeasured += measuredOut
    else state.completionTokensEstimated += estimatedOutputTokens
    return snapshot()
  }

  function snapshot() {
    const totals = totalsWith(0, 0)
    return {
      ...state,
      inputTokensAccounted: totals.input,
      outputTokensAccounted: totals.output,
      estimatedUsdAccounted: totals.usd,
      note: 'Local spend accounting is not a provider-side billing cap.',
    }
  }

  return { assertBeforeCall, recordAttempt, snapshot }
}

function redactConfig(config) {
  return {
    model: config.model,
    hiddenThink: config.hiddenThink,
    maxProviderCalls: config.maxProviderCalls,
    maxInputTokens: config.maxInputTokens,
    maxOutputTokens: config.maxOutputTokens,
    maxSpendUsd: config.maxSpendUsd,
    maxConcurrency: config.maxConcurrency,
    hasApiKey: Boolean(config.apiKey),
    apiKeyPreview: null,
    sourceSha: config.sourceSha || null,
    openaiModelConfirmed: config.openaiModelConfirmed,
    hiddenThinkConfirmed: config.hiddenThinkConfirmed,
    spendControlNote:
      'maxSpendUsd is a local abort estimate using list prices. It is not a guaranteed OpenAI billing cap.',
  }
}

module.exports = {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  estimateUsd,
  redactConfig,
}

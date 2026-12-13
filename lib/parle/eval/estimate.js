const { GPT4O_MINI_USD, STREAM_TEMPERATURE } = require('./constants')
const { shouldRunHiddenThink } = require('../hiddenThink')

function charsToTokens(chars) {
  return Math.ceil(Number(chars || 0) / 4)
}

function estimateCell(cell, assembled, { hiddenThink = false, outputTokens = 220 } = {}) {
  if (!cell.applicable) {
    return { applicable: false, providerCalls: 0, inputTokens: 0, outputTokens: 0 }
  }
  if (assembled?.preModel?.bypass) {
    return {
      applicable: true,
      bypass: true,
      bypassKind: assembled.preModel.kind,
      providerCalls: 0,
      inputTokens: 0,
      outputTokens: 0,
    }
  }
  const inputTokens = charsToTokens(assembled?.estimatedInputChars || 12000)
  const think = hiddenThink && assembled?.thinkWouldRun && shouldRunHiddenThink(cell.modeId)
  const thinkIn = think ? Math.ceil(inputTokens * 0.25) : 0
  const thinkOut = think ? 180 : 0
  return {
    applicable: true,
    bypass: false,
    providerCalls: 1 + (think ? 1 : 0),
    streamCalls: 1,
    thinkCalls: think ? 1 : 0,
    inputTokens: inputTokens + thinkIn,
    outputTokens: outputTokens + thinkOut,
  }
}

function estimatePlan(rows, { hiddenThink, repeats = 1, prices = GPT4O_MINI_USD } = {}) {
  let providerCalls = 0
  let inputTokens = 0
  let outputTokens = 0
  let bypass = 0
  let excluded = 0
  for (const row of rows) {
    if (!row.applicable) {
      excluded += 1
      continue
    }
    const est = estimateCell(row.cell, row.assembled, { hiddenThink })
    if (est.bypass) bypass += 1
    providerCalls += est.providerCalls * repeats
    inputTokens += est.inputTokens * repeats
    outputTokens += est.outputTokens * repeats
  }
  const usd =
    (inputTokens / 1e6) * prices.inputPerM + (outputTokens / 1e6) * prices.outputPerM
  return {
    repeats,
    hiddenThink,
    temperature: STREAM_TEMPERATURE,
    applicable: rows.filter((r) => r.applicable).length,
    excluded,
    bypassNoProvider: bypass,
    expectedProviderCalls: providerCalls,
    estimatedInputTokens: inputTokens,
    estimatedOutputTokens: outputTokens,
    estimatedUsdGpt4oMini: Math.round(usd * 10000) / 10000,
    priceAssumption: prices,
    tokenBasis: 'estimate_chars_div_4_not_measured',
  }
}

module.exports = { charsToTokens, estimateCell, estimatePlan }

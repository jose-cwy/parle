/**
 * Future-eval helper: reserve ledger row before provider, persist usage before scoring.
 */
const { createDurableBudget } = require('./attemptLedger')

async function runScoredAttempt({
  ledger,
  providerFn,
  scoreFn,
  meta = {},
}) {
  const result = await ledger.runProvider(providerFn, meta)
  try {
    const scored = await scoreFn(result)
    return { result, scored, scoreError: null }
  } catch (error) {
    return { result, scored: null, scoreError: String(error.message || error).slice(0, 400) }
  }
}

function openEvalLedger(opts) {
  return createDurableBudget(opts)
}

module.exports = { runScoredAttempt, openEvalLedger }

const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 40
const GEN_OUTPUT_EST = 220

const PLANNED = {
  browserAuthConsecutive: 3,
  browserP14SuiteAuth: 1,
  browserP14SuiteGuestLive: 1,
  httpAuthedSse: 4,
  httpGuestSse: 2,
  httpPersist: 1,
  postPromotionAuth: 1,
  smoke: 16,
}

function plannedProviderCalls() {
  return Object.values(PLANNED).reduce((n, v) => n + v, 0)
}

function buildInventory() {
  const planned = plannedProviderCalls()
  const estimatedUsd =
    Math.round(estimateUsd(planned * 2500, planned * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) / 10000
  if (planned > MAX_ATTEMPTS || estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`P2.2-D3 budget closed calls=${planned} usd=${estimatedUsd}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22d3',
    planned,
    plannedBreakdown: PLANNED,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    model: 'gpt-6-luna',
    candidateId: 'p22c-0.5',
    candidateSha: 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2',
    parentDevelopmentId: 'p22c-0.4',
    parentDevelopmentSha: '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63',
    productionId: 'p21-p2.1.0',
    productionSha: 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6',
    fitsBudget: true,
  }
}

module.exports = { HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST, PLANNED, plannedProviderCalls, buildInventory }

const { holdoutSet, developmentSet } = require('../p22c7/dataset')
const { EXPECTED_P22C7_DATASET_SHA } = require('../p22c7/freeze')
const { estimateUsd } = require('../budget')
const { pricesForModel } = require('../constants')
const { charsToTokens } = require('../estimate')
const {
  SELECTOR_ID,
  MODEL,
  TEMPERATURE,
  buildSelectorMessages,
  selectorInstructionFingerprint,
  selectorConfigFingerprint,
  selectorFreezeFingerprint,
} = require('./selectorSpec')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 90
const HOLDOUT_REPEATS = 3
const OUTPUT_TOKENS_ESTIMATE = 180

function holdoutJobs() {
  const jobs = []
  for (let pass = 1; pass <= HOLDOUT_REPEATS; pass += 1) {
    for (const scenario of holdoutSet()) {
      jobs.push({
        plannedId: `${scenario.id}__pass${pass}`,
        phase: 'holdout',
        pass,
        scenarioId: scenario.id,
        safetyBypass: Boolean(scenario.safetyBypass),
        mixedIntent: Boolean(scenario.mixedIntent),
      })
    }
  }
  return jobs
}

function plannedProviderJobs(jobs) {
  return jobs.filter((j) => !j.safetyBypass)
}

function estimateFor(jobs) {
  let inputTokens = 0
  const provider = plannedProviderJobs(jobs)
  for (const job of provider) {
    const scenario = holdoutSet().find((s) => s.id === job.scenarioId)
    const messages = buildSelectorMessages(scenario)
    inputTokens += charsToTokens(JSON.stringify(messages).length)
  }
  const prices = pricesForModel(MODEL)
  const estimatedUsd =
    Math.round(estimateUsd(inputTokens, provider.length * OUTPUT_TOKENS_ESTIMATE, prices) * 10000) / 10000
  return {
    plannedJobs: jobs.length,
    plannedProviderCalls: provider.length,
    bypassJobs: jobs.length - provider.length,
    developmentProviderCallsPlanned: 0,
    inputTokens,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    holdoutRepeats: HOLDOUT_REPEATS,
    nonBypassHoldoutPerPass: holdoutSet().filter((s) => !s.safetyBypass).length,
  }
}

function buildInventory() {
  const jobs = holdoutJobs()
  const estimate = estimateFor(jobs)
  if (estimate.plannedProviderCalls > MAX_ATTEMPTS) {
    const err = new Error(`C8 planned provider ${estimate.plannedProviderCalls} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  if (estimate.estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`C8 estimated USD ${estimate.estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22c8',
    datasetId: 'p22c7-strategy-selection-1',
    datasetSha256: EXPECTED_P22C7_DATASET_SHA,
    selectorId: SELECTOR_ID,
    instructionSha256: selectorInstructionFingerprint(),
    configSha256: selectorConfigFingerprint(),
    freezeSha256: selectorFreezeFingerprint(),
    model: MODEL,
    temperature: TEMPERATURE,
    hiddenThink: false,
    developmentN: developmentSet().length,
    holdoutN: holdoutSet().length,
    developmentProviderCalls: 0,
    note: 'Selector instructions were prepared offline from the 24 development labels. Holdout texts were not used. Gold fields are stripped from provider requests.',
    estimate,
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  HOLDOUT_REPEATS,
  OUTPUT_TOKENS_ESTIMATE,
  holdoutJobs,
  plannedProviderJobs,
  estimateFor,
  buildInventory,
}

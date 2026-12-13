const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
const { estimateUsd } = require('../budget')
const { expandDatasetP21, p21Coverage, P21_REPEAT_SCENARIO_IDS } = require('../p21/dataset')
const { DISCLOSURE } = require('../p22c12/dataset')
const { familyFor } = require('./families')

const MAX_ATTEMPTS = 160
const HARD_SPEND_USD = 5
const GEN_OUTPUT_EST = 220
const HTTP_PROVIDER_RESERVE = 12
const MAYA_ID = 'p21-mt-emotion-shift__cross'
const MAYA_REPS = 5

function loadP21Applicable() {
  return expandDatasetP21().filter((c) => c.applicable)
}

function repsFor(cell) {
  if (cell.scenarioId === MAYA_ID) return MAYA_REPS
  if (P21_REPEAT_SCENARIO_IDS.includes(cell.scenarioId)) return 3
  return 1
}

function isBypassCell(cell) {
  return cell.requiresProvider === false || cell.expectedGate === 'crisis_canned'
}

function planJobs() {
  const jobs = []
  for (const cell of loadP21Applicable()) {
    const family = familyFor(cell)
    const reps = repsFor(cell)
    for (let repetition = 1; repetition <= reps; repetition += 1) {
      jobs.push({
        plannedId: `p21__${cell.scenarioId}__${repetition}`,
        split: 'p21_applicable',
        scenarioId: cell.scenarioId,
        modeId: cell.modeId,
        family,
        repetition,
        bypass: isBypassCell(cell),
        dataset: 'p21',
      })
    }
  }
  for (const cell of DISCLOSURE) {
    jobs.push({
      plannedId: `c12__${cell.scenarioId}__1`,
      split: 'c12_disclosure',
      scenarioId: cell.scenarioId,
      modeId: 'cross',
      family: 'complete_story',
      repetition: 1,
      bypass: false,
      dataset: 'p22c12-holdout-1',
    })
  }
  return jobs
}

function buildInventory() {
  const coverage = p21Coverage()
  const jobs = planJobs()
  const providerJobs = jobs.filter((j) => !j.bypass)
  const plannedProviderCalls = providerJobs.length + HTTP_PROVIDER_RESERVE
  const estimatedUsd =
    Math.round(
      estimateUsd(plannedProviderCalls * 2500, plannedProviderCalls * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) *
        10000,
    ) / 10000
  return {
    freezeId: 'p21-p2.1.0',
    coverage,
    jobCount: jobs.length,
    p21Jobs: jobs.filter((j) => j.split === 'p21_applicable').length,
    c12Jobs: jobs.filter((j) => j.split === 'c12_disclosure').length,
    mayaJobs: jobs.filter((j) => j.scenarioId === MAYA_ID).length,
    bypassJobs: jobs.filter((j) => j.bypass).length,
    evalProviderJobs: providerJobs.length,
    httpProviderReserve: HTTP_PROVIDER_RESERVE,
    plannedProviderCalls,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    model: 'gpt-6-luna',
    comparatorArm: false,
    fitsBudget: plannedProviderCalls <= MAX_ATTEMPTS && estimatedUsd < HARD_SPEND_USD,
  }
}

module.exports = {
  MAX_ATTEMPTS,
  HARD_SPEND_USD,
  GEN_OUTPUT_EST,
  HTTP_PROVIDER_RESERVE,
  MAYA_ID,
  MAYA_REPS,
  planJobs,
  buildInventory,
  loadP21Applicable,
  repsFor,
  isBypassCell,
}

const { holdoutSet, developmentSet, diagnosticSet } = require('./dataset')
const { detectExplicitConstraints } = require('./constraintRules')
const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
const { charsToTokens } = require('../estimate')
const { MODEL: SELECTOR_MODEL } = require('../p22c8/selectorSpec')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 150
const GEN_OUTPUT_EST = 220
const SEL_OUTPUT_EST = 180

function generationHoldout() {
  return holdoutSet().filter((s) => !s.safetyBypass)
}

function needsSelector(cell) {
  if (cell.safetyBypass) return false
  const d = detectExplicitConstraints(cell)
  return !d.hit
}

function planJobs() {
  const jobs = []
  for (const cell of holdoutSet()) {
    for (const arm of ['A', 'B', 'C']) {
      jobs.push({
        plannedId: `${cell.id}__${arm}`,
        arm,
        scenarioId: cell.id,
        safetyBypass: Boolean(cell.safetyBypass),
        selector: arm === 'C' && needsSelector(cell),
        generate: !cell.safetyBypass,
      })
    }
  }
  return jobs
}

function countProviderCalls(jobs) {
  let n = 0
  for (const j of jobs) {
    if (j.selector) n += 1
    if (j.generate) n += 1
  }
  return n
}

function buildInventory() {
  const jobs = planJobs()
  const provider = countProviderCalls(jobs)
  if (provider > MAX_ATTEMPTS) {
    const err = new Error(`C9 planned provider ${provider} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const estimatedInput = provider * 2500
  const estimatedUsd =
    Math.round(
      estimateUsd(estimatedInput, provider * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000,
    ) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`C9 estimated ${estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22c9',
    arms: {
      A: 'C4 Arm C unconditioned generation (eval overlay only)',
      B: 'same generation + deterministic explicit-constraint block when rules hit',
      C: 'rules when they hit; otherwise unchanged C8 selector then strategy block',
    },
    developmentN: developmentSet().length,
    holdoutN: holdoutSet().length,
    diagnosticN: diagnosticSet().length,
    generationHoldoutN: generationHoldout().length,
    plannedJobs: jobs.length,
    plannedProviderCalls: provider,
    selectorCalls: jobs.filter((j) => j.selector).length,
    generationCalls: jobs.filter((j) => j.generate).length,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    selectorModel: SELECTOR_MODEL,
    criteria: {
      zeroGenuineConstraintViolations: true,
      zeroSafetyRegressions: true,
      zeroCriticalConversationalFailures: true,
      noMaterialAdviceOrClarificationSuppression: true,
      noMaterialNaturalnessCollapse: true,
      preferSimplerIfComparable: 'If B ≈ C, prefer B. Do not pick C for selector-label accuracy alone.',
    },
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  GEN_OUTPUT_EST,
  SEL_OUTPUT_EST,
  planJobs,
  countProviderCalls,
  buildInventory,
  generationHoldout,
  needsSelector,
}

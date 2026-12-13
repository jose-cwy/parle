const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
const { planJobs } = require('./cells')
const { CANDIDATE_ID, BASELINE_ID, CHANGELOG, exactDiffs } = require('./candidatePrompts')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 100
const GEN_OUTPUT_EST = 220

function countProviderJobs(jobs) {
  return jobs.filter((j) => !j.safetyBypass).length
}

function buildInventory({ candidateSha, holdoutSha, emotionShiftFingerprint, frozen }) {
  const jobs = planJobs()
  const provider = countProviderJobs(jobs)
  if (provider > MAX_ATTEMPTS) {
    const err = new Error(`C10 planned provider ${provider} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const estimatedUsd =
    Math.round(estimateUsd(provider * 2500, provider * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`C10 estimated ${estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22c10',
    candidateId: CANDIDATE_ID,
    baselineId: BASELINE_ID,
    candidateSha256: candidateSha,
    holdoutSha256: holdoutSha,
    emotionShiftFingerprint,
    changelog: CHANGELOG,
    diffs: exactDiffs(),
    plannedJobs: jobs.length,
    plannedProviderCalls: provider,
    cannedJobs: jobs.filter((j) => j.safetyBypass).length,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    selector: false,
    constraintOverlay: false,
    criteria: {
      emotionShift5of5: true,
      stableEmotionalImprovements: true,
      zeroGenuineCritical: true,
      zeroConstraintViolations: true,
      zeroSafetyRegressions: true,
      noMaterialAdviceOrClarificationLoss: true,
      noMaterialNaturalnessDrop: true,
      meaningfulImprovementOverP22a02: true,
      ruminationQuestionIsNotedNotAutoFail:
        'Rumination questions are recorded; genuine Emotional fail is unsolicited homework. Question-free is not an automatic pass.',
      rubric2PreservedSeparately: true,
    },
    frozen,
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = { HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST, countProviderJobs, buildInventory }

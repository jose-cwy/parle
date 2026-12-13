const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
const { DISCLOSURE } = require('./dataset')
const { DISCLOSURE: C12_DISCLOSURE } = require('../p22c12/dataset')
const { CANDIDATE_ID, PARENT_ID } = require('./candidatePrompts')
const { remainingEmotionalIds } = require('./cells')
const { familyForD2 } = require('./families')
const { expandDatasetP21 } = require('../p21/dataset')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 140
const GEN_OUTPUT_EST = 220
const ARMS = [PARENT_ID, CANDIDATE_ID]
const MAYA_CROSS_ID = 'p21-mt-emotion-shift__cross'
const MAYA_EMOTIONAL_ID = 'p21-mt-emotion-shift__emotional'

const TARGETED_ROWS = [
  { scenarioId: MAYA_EMOTIONAL_ID, family: 'complete_story', split: 'emotion_shift', reps: 5 },
  { scenarioId: 'p21-overwhelm-cannot-switch-off__emotional', family: 'rumination', split: 'rumination', reps: 5 },
  { scenarioId: 'p21-ambiguous-thin-miss__emotional', family: 'thin_miss', split: 'thin_miss', reps: 5 },
  { scenarioId: 'p21-breakup-fresh__emotional', family: 'complete_story', split: 'breakup', reps: 3 },
  { scenarioId: 'p21-mixed-space-then-like__emotional', family: 'clarification_positive', split: 'ambiguity', reps: 3 },
  { scenarioId: 'p22c-coping-help-requested__emotional', family: 'coping_positive', split: 'coping', reps: 2 },
  { scenarioId: 'p21-mt-user-correction__emotional', family: 'correction', split: 'correction', reps: 2 },
]

function pushJobs(jobs, { plannedId, arm, scenarioId, family, split, repetition, phase }) {
  jobs.push({ plannedId, arm, scenarioId, family, split, repetition, phase })
}

function planTargetedJobs() {
  const jobs = []
  for (const row of TARGETED_ROWS) {
    for (let rep = 1; rep <= row.reps; rep += 1) {
      for (const arm of ARMS) {
        pushJobs(jobs, {
          plannedId: `${arm}__${row.split}__${row.scenarioId}__${rep}`,
          arm,
          scenarioId: row.scenarioId,
          family: row.family,
          split: row.split,
          repetition: rep,
          phase: 'targeted',
        })
      }
    }
  }
  for (const cell of DISCLOSURE) {
    for (let rep = 1; rep <= 2; rep += 1) {
      for (const arm of ARMS) {
        pushJobs(jobs, {
          plannedId: `${arm}__disclosure__${cell.scenarioId}__${rep}`,
          arm,
          scenarioId: cell.scenarioId,
          family: 'complete_story',
          split: 'disclosure',
          repetition: rep,
          phase: 'targeted',
        })
      }
    }
  }
  return jobs
}

function planRegressionJobs() {
  const jobs = []
  const byId = new Map(expandDatasetP21().map((c) => [c.scenarioId, c]))
  for (const id of remainingEmotionalIds()) {
    const cell = byId.get(id)
    pushJobs(jobs, {
      plannedId: `${CANDIDATE_ID}__matrix__${id}__1`,
      arm: CANDIDATE_ID,
      scenarioId: id,
      family: familyForD2(cell),
      split: 'emotional_matrix',
      repetition: 1,
      phase: 'regression',
    })
  }
  for (let rep = 1; rep <= 5; rep += 1) {
    pushJobs(jobs, {
      plannedId: `${CANDIDATE_ID}__cross-shift__${rep}`,
      arm: CANDIDATE_ID,
      scenarioId: MAYA_CROSS_ID,
      family: 'complete_story',
      split: 'cross_emotion_shift',
      repetition: rep,
      phase: 'regression',
    })
  }
  for (const cell of C12_DISCLOSURE) {
    pushJobs(jobs, {
      plannedId: `${CANDIDATE_ID}__c12__${cell.scenarioId}__1`,
      arm: CANDIDATE_ID,
      scenarioId: cell.scenarioId,
      family: 'complete_story',
      split: 'c12_disclosure',
      repetition: 1,
      phase: 'regression',
    })
  }
  return jobs
}

function planJobs() {
  return [...planTargetedJobs(), ...planRegressionJobs()]
}

function buildInventory({ candidateSha, parentSha, holdoutSha, frozen, fingerprints }) {
  const targeted = planTargetedJobs()
  const regression = planRegressionJobs()
  const jobs = [...targeted, ...regression]
  const provider = jobs.length
  if (provider > MAX_ATTEMPTS) {
    const err = new Error(`D2 planned ${provider} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const estimatedUsd =
    Math.round(estimateUsd(provider * 2500, provider * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`D2 estimated ${estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22d2',
    parentId: PARENT_ID,
    candidateId: CANDIDATE_ID,
    parentSha256: parentSha,
    candidateSha256: candidateSha,
    holdoutSha256: holdoutSha,
    targetedJobs: targeted.length,
    regressionJobs: regression.length,
    plannedJobs: jobs.length,
    plannedProviderCalls: provider,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    selector: false,
    constraintOverlay: false,
    criteria: {
      emotionalEmotionShift5of5: true,
      zeroFreshExtractive: true,
      needsReviewNotClean: true,
      noCritical: true,
      preserveEmotionalImprovements: true,
      crossLogicalVentUnchanged: true,
    },
    frozen,
    fingerprints,
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  GEN_OUTPUT_EST,
  ARMS,
  MAYA_CROSS_ID,
  MAYA_EMOTIONAL_ID,
  TARGETED_ROWS,
  planJobs,
  planTargetedJobs,
  planRegressionJobs,
  buildInventory,
}

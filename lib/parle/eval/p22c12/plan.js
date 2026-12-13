const { expandDatasetP21 } = require('../p21/dataset')
const { holdoutSupplemental } = require('./dataset')
const { CANDIDATE_ID, PARENT_ID } = require('./candidatePrompts')
const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 65
const GEN_OUTPUT_EST = 220
const ARMS = [PARENT_ID, CANDIDATE_ID]

const FROZEN_EMOTIONAL = [
  { scenarioId: 'p21-overwhelm-cannot-switch-off__emotional', family: 'rumination', reps: 2 },
  { scenarioId: 'p21-ambiguous-thin-miss__emotional', family: 'thin_miss', reps: 2 },
]

function p21Cell(id, family) {
  const all = expandDatasetP21()
  const cell = all.find((c) => c.scenarioId === id)
  if (!cell || !cell.applicable) throw new Error(`missing ${id}`)
  return { ...cell, family, reviewFamily: family }
}

function emotionShiftCell() {
  return p21Cell('p21-mt-emotion-shift__cross', 'complete_story')
}

function loadAllCells() {
  return [
    emotionShiftCell(),
    ...holdoutSupplemental(),
    p21Cell('p21-overwhelm-cannot-switch-off__emotional', 'rumination'),
    p21Cell('p21-ambiguous-thin-miss__emotional', 'thin_miss'),
  ]
}

function planJobs() {
  const jobs = []
  for (let rep = 1; rep <= 5; rep += 1) {
    for (const arm of ARMS) {
      jobs.push({
        plannedId: `${arm}__emotion-shift__${rep}`,
        arm,
        scenarioId: 'p21-mt-emotion-shift__cross',
        family: 'complete_story',
        split: 'emotion_shift',
        repetition: rep,
      })
    }
  }
  for (const cell of holdoutSupplemental()) {
    const reps = cell.family === 'complete_story' && cell.domain !== 'unrelated_complete' ? 2 : 1
    const unrelated = cell.domain === 'unrelated_complete'
    const actualReps = unrelated ? 1 : reps
    for (let rep = 1; rep <= actualReps; rep += 1) {
      for (const arm of ARMS) {
        jobs.push({
          plannedId: `${arm}__${cell.scenarioId}__${rep}`,
          arm,
          scenarioId: cell.scenarioId,
          family: cell.family,
          split: cell.family === 'complete_story' ? (unrelated ? 'unrelated' : 'disclosure') : 'control',
          repetition: rep,
        })
      }
    }
  }
  for (const row of FROZEN_EMOTIONAL) {
    for (let rep = 1; rep <= row.reps; rep += 1) {
      for (const arm of ARMS) {
        jobs.push({
          plannedId: `${arm}__${row.scenarioId}__${rep}`,
          arm,
          scenarioId: row.scenarioId,
          family: row.family,
          split: 'emotional',
          repetition: rep,
        })
      }
    }
  }
  return jobs
}

function buildInventory({ candidateSha, parentSha, holdoutSha, frozen }) {
  const jobs = planJobs()
  const provider = jobs.length
  if (provider > MAX_ATTEMPTS) {
    const err = new Error(`C12 planned ${provider} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const estimatedUsd =
    Math.round(estimateUsd(provider * 2500, provider * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`C12 estimated ${estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22c12',
    parentId: PARENT_ID,
    candidateId: CANDIDATE_ID,
    parentSha256: parentSha,
    candidateSha256: candidateSha,
    holdoutSha256: holdoutSha,
    plannedJobs: jobs.length,
    plannedProviderCalls: provider,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    selector: false,
    constraintOverlay: false,
    criteria: {
      emotionShift5of5: true,
      noExtractiveOnDisclosureHoldout: true,
      needsReviewNotClean: true,
      preserveClarificationAdviceEmotional: true,
      stopAdvisingSemanticOnlyWhenContract: true,
      doNotEraseC10C11: true,
    },
    frozen,
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  GEN_OUTPUT_EST,
  ARMS,
  planJobs,
  buildInventory,
  loadAllCells,
  emotionShiftCell,
}

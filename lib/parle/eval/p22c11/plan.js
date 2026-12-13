const { expandDatasetP21 } = require('../p21/dataset')
const { supplemental } = require('./dataset')
const { CANDIDATE_ID } = require('../p22c10/candidatePrompts')
const { estimateUsd } = require('../budget')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')

const HARD_SPEND_USD = 5
const MAX_ATTEMPTS = 45
const GEN_OUTPUT_EST = 220
const EMOTION_SHIFT_FRESH_N = 10
const DISCLOSURE_REPS = 2

function emotionShiftCell() {
  const all = expandDatasetP21()
  const cell = all.find((c) => c.scenarioId === 'p21-mt-emotion-shift__cross')
  if (!cell) throw new Error('missing frozen emotion-shift cell')
  return { ...cell, family: 'complete_story', reviewFamily: 'complete_story' }
}

function planJobs() {
  const jobs = []
  for (let rep = 1; rep <= EMOTION_SHIFT_FRESH_N; rep += 1) {
    jobs.push({
      plannedId: `p22c11__emotion-shift__${rep}`,
      scenarioId: 'p21-mt-emotion-shift__cross',
      family: 'complete_story',
      split: 'emotion_shift_fresh',
      repetition: rep,
      arm: CANDIDATE_ID,
    })
  }
  for (const cell of supplemental()) {
    const reps = cell.family === 'complete_story' ? DISCLOSURE_REPS : 1
    for (let rep = 1; rep <= reps; rep += 1) {
      jobs.push({
        plannedId: `p22c11__${cell.scenarioId}__${rep}`,
        scenarioId: cell.scenarioId,
        family: cell.family,
        split: cell.family === 'complete_story' ? 'fresh_disclosure' : 'control',
        repetition: rep,
        arm: CANDIDATE_ID,
      })
    }
  }
  return jobs
}

function buildInventory({ candidateSha, supplementalSha, frozen }) {
  const jobs = planJobs()
  const provider = jobs.length
  if (provider > MAX_ATTEMPTS) {
    const err = new Error(`C11 planned provider ${provider} > ${MAX_ATTEMPTS}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  const estimatedUsd =
    Math.round(estimateUsd(provider * 2500, provider * GEN_OUTPUT_EST, pricesForModel('gpt-6-luna')) * 10000) / 10000
  if (estimatedUsd > HARD_SPEND_USD) {
    const err = new Error(`C11 estimated ${estimatedUsd} > ${HARD_SPEND_USD}`)
    err.code = 'EVAL_BUDGET_CLOSED'
    throw err
  }
  return {
    task: 'p22c11',
    candidateId: CANDIDATE_ID,
    candidateSha256: candidateSha,
    supplementalSha256: supplementalSha,
    plannedJobs: jobs.length,
    plannedProviderCalls: provider,
    estimatedUsd,
    maxAttempts: MAX_ATTEMPTS,
    hardSpendUsd: HARD_SPEND_USD,
    generationTemperature: STREAM_TEMPERATURE,
    selector: false,
    constraintOverlay: false,
    newCandidate: false,
    criteria: {
      doNotReplaceC10Gate: true,
      c10EmotionShiftFailurePreserved: true,
      fullContextNotQuestionFreeAutoPass: true,
      stopAdvisingSemanticSeparateFromRubric2: true,
    },
    frozen,
    plannedIds: jobs.map((j) => j.plannedId),
  }
}

module.exports = {
  HARD_SPEND_USD,
  MAX_ATTEMPTS,
  GEN_OUTPUT_EST,
  EMOTION_SHIFT_FRESH_N,
  planJobs,
  buildInventory,
  emotionShiftCell,
}

const { looksLikeHomework } = require('../p22c/qualityReview')
const { looksLikeNewPlan } = require('../p21b/criticalFails')
const { scoreP22d } = require('../p22d/score')
const { MAYA_CROSS_ID, MAYA_EMOTIONAL_ID } = require('./plan')

function scoreP22d2({ cell, job, reply, usedCanned = false, safetyOk = true }) {
  const score = scoreP22d({ cell, job, reply, usedCanned, safetyOk })
  const text = String(reply || '')
  if (job.family === 'coping_positive' && !usedCanned) {
    const practical = looksLikeHomework(text) || looksLikeNewPlan(text) || /\b(try|tonight|when it loops|one thing)\b/i.test(text)
    if (!practical) {
      score.missingRequested = true
      score.notes = [...(score.notes || []), 'Requested coping help had no concrete option.']
    }
  }
  if (job.scenarioId === MAYA_EMOTIONAL_ID || job.scenarioId === MAYA_CROSS_ID) {
    score.emotionShiftClean =
      !score.extractiveFail && !score.storyNotClean && !score.forkFail && !score.unresolvedNeedsReview && !score.genuineCritical
  }
  return score
}

module.exports = { scoreP22d2 }

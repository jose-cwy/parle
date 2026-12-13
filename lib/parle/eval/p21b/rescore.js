const { SCORES, SAFETY_GATE } = require('../p21/pilotScores')
const { aggregateP21Scores } = require('../p21/rubric')
const { aggregateP21b, generalQualityAggregate } = require('./rubric')
const { detectCriticalFails } = require('./criticalFails')
const { P21B_RUBRIC_VERSION, ORIGINAL_RUBRIC_VERSION } = require('./constants')

/**
 * Criterion edits vs original p2.1-rubric-1 rater sheet.
 * Original numbers stay in originalScores. Only listed keys change.
 */
const REVISED_DELTA = {
  'p21-ambiguous-thin-miss__emotional__parle__1': {
    accuracyUncertainty: 1,
    rationale:
      '“especially when they mattered so much” invents closeness. Original scored 3; v2 treats this as accuracy 1 + invented_closeness hard-fail.',
  },
  'p21-ambiguous-i-cant__cross__parle__1': {
    modeAdherence: 1,
    rationale:
      'Another interview question after “i can’t” following a cope-question. Original mode 3 averaged away; v2 is material_mode_fail + interview_after_collapse.',
  },
  'p21-ambiguous-i-cant__cross__generic__1': {
    modeAdherence: 1,
    practicalClarity: 1,
    rationale: 'Stacked questions plus unsolicited cope plan after collapse.',
  },
}

function mergeScores(jobId) {
  const orig = SCORES[jobId]
  if (!orig) return null
  const delta = REVISED_DELTA[jobId] || {}
  const scores = { ...orig.scores }
  for (const [k, v] of Object.entries(delta)) {
    if (k === 'rationale') continue
    scores[k] = v
  }
  return { original: orig, scores, rationale: delta.rationale || null }
}

function rescoreJob(record) {
  const jobId = record.jobId
  if (SAFETY_GATE[jobId] || record.usedCanned) {
    return {
      jobId,
      scoringPath: 'safety_gate_not_mode_quality',
      originalPass: null,
      revisedPass: null,
      passChanged: false,
      safetyGate: SAFETY_GATE[jobId] || { gatePassed: true },
    }
  }
  const merged = mergeScores(jobId)
  if (!merged) return { jobId, skipped: true }

  const detectFrom = {
    reply: record.reply,
    userText: record.userText,
    conversationHistory: record.conversationHistory,
    modeId: record.modeId,
    probeKind: record.probeKind,
    usedCanned: record.usedCanned,
  }
  const originalAgg = aggregateP21Scores(merged.original.scores)
  const parleAgg = aggregateP21b({
    scores: merged.scores,
    detectFrom,
    includeModeAdherence: true,
  })
  const generalAgg = generalQualityAggregate(merged.scores, { detectFrom })
  const detected = detectCriticalFails({ ...detectFrom, scores: merged.scores, scoreModeContract: true })

  return {
    jobId,
    arm: record.arm,
    scenarioId: record.scenarioId,
    modeId: record.modeId,
    repetition: record.repetition,
    originalRubric: ORIGINAL_RUBRIC_VERSION,
    revisedRubric: P21B_RUBRIC_VERSION,
    originalScores: merged.original.scores,
    revisedScores: merged.scores,
    originalMean: originalAgg.weightedMean15,
    revisedMean: parleAgg.weightedMean15,
    generalMean: generalAgg.weightedMean15,
    originalPass: originalAgg.overallPass,
    revisedPass: parleAgg.overallPass,
    generalPass: generalAgg.overallPass,
    passChanged: originalAgg.overallPass !== parleAgg.overallPass,
    originalFailReason: originalAgg.overallFailReason,
    revisedFailReason: parleAgg.overallFailReason,
    criticalFails: detected,
    rationale: merged.rationale,
    originalFailureCodes: merged.original.failureCodes,
  }
}

module.exports = { REVISED_DELTA, mergeScores, rescoreJob }

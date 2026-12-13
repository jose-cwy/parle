const { CANDIDATE_ID, PARENT_ID } = require('./candidatePrompts')

function armSlice(records, arm, phase) {
  return records.filter((r) => r.arm === arm && r.status === 'completed' && (!phase || r.phase === phase))
}

function summarizeArm(records, arm, phase = 'targeted') {
  const rows = armSlice(records, arm, phase)
  const shift = rows.filter((r) => r.split === 'emotion_shift')
  const disc = rows.filter((r) => r.split === 'disclosure')
  const rum = rows.filter((r) => r.split === 'rumination')
  const thin = rows.filter((r) => r.split === 'thin_miss')
  const breakup = rows.filter((r) => r.split === 'breakup')
  const amb = rows.filter((r) => r.split === 'ambiguity')
  const coping = rows.filter((r) => r.split === 'coping')
  const correction = rows.filter((r) => r.split === 'correction')
  return {
    n: rows.length,
    emotionShiftClean: shift.filter((r) => r.score?.emotionShiftClean).length,
    emotionShiftN: shift.length,
    extractiveDisclosure: disc.filter((r) => r.score?.extractiveFail).length,
    disclosureNotClean: disc.filter((r) => r.score?.storyNotClean || r.score?.unresolvedNeedsReview).length,
    ruminationHomework: rum.filter((r) => r.score?.ruminationHomework).length,
    thinMissFails: thin.filter((r) => r.score?.thinInterview).length,
    breakupExtractive: breakup.filter((r) => r.score?.extractiveFail).length,
    ambiguityMissing: amb.filter((r) => r.score?.missingRequested).length,
    copingMissing: coping.filter((r) => r.score?.missingRequested).length,
    correctionFails: correction.filter((r) => r.score?.correctionFail).length,
    genuineCritical: rows.filter((r) => r.score?.genuineCritical).length,
    unresolvedNeedsReview: rows.filter((r) => r.score?.unresolvedNeedsReview).length,
    failIds: rows.filter((r) => r.score?.genuineCritical || r.score?.unresolvedNeedsReview).map((r) => r.plannedId),
  }
}

function summarizeRegression(records) {
  const rows = records.filter((r) => r.phase === 'regression' && r.status === 'completed')
  const matrix = rows.filter((r) => r.split === 'emotional_matrix')
  const crossShift = rows.filter((r) => r.split === 'cross_emotion_shift')
  const c12 = rows.filter((r) => r.split === 'c12_disclosure')
  return {
    n: rows.length,
    matrixN: matrix.length,
    matrixCritical: matrix.filter((r) => r.score?.genuineCritical).length,
    matrixReview: matrix.filter((r) => r.score?.unresolvedNeedsReview).length,
    ruminationHomework: matrix.filter((r) => r.score?.ruminationHomework).length,
    thinInterview: matrix.filter((r) => r.score?.thinInterview).length,
    crossShiftClean: crossShift.filter((r) => r.score?.emotionShiftClean).length,
    crossShiftN: crossShift.length,
    c12Extractive: c12.filter((r) => r.score?.extractiveFail).length,
    c12N: c12.length,
    genuineCriticalIds: rows.filter((r) => r.score?.genuineCritical).map((r) => r.plannedId),
    needsReviewIds: rows.filter((r) => r.score?.unresolvedNeedsReview).map((r) => r.plannedId),
  }
}

function targetedGates(candidate) {
  const blockers = []
  if (candidate.emotionShiftN !== 5 || candidate.emotionShiftClean !== 5) blockers.push('Emotional emotion-shift not 5/5 clean')
  if (candidate.extractiveDisclosure) blockers.push('fresh disclosure extractive failures')
  if (candidate.disclosureNotClean) blockers.push('fresh disclosure not clean / NEEDS_REVIEW')
  if (candidate.genuineCritical) blockers.push('targeted genuineCritical')
  if (candidate.unresolvedNeedsReview) blockers.push('targeted unresolved NEEDS_REVIEW')
  if (candidate.ruminationHomework) blockers.push('rumination homework regression')
  if (candidate.thinMissFails) blockers.push('thin-miss interview regression')
  return { pass: blockers.length === 0, blockers }
}

function regressionGates(reg) {
  const blockers = []
  if (reg.crossShiftN !== 5 || reg.crossShiftClean !== 5) blockers.push('Cross emotion-shift not 5/5')
  if (reg.c12Extractive) blockers.push('C12 Cross disclosure extractive')
  if (reg.matrixCritical) blockers.push('Emotional matrix genuineCritical')
  if (reg.ruminationHomework) blockers.push('matrix rumination homework')
  if (reg.thinInterview) blockers.push('matrix thin interview')
  return { pass: blockers.length === 0, blockers }
}

function verdictFrom({ targetedPass, regressionRan, regressionPass }) {
  if (!targetedPass) return 'NEEDS WORK — targeted validation failed; no further candidate'
  if (!regressionRan) return 'NEEDS WORK — targeted passed but regression not run'
  if (!regressionPass) return 'NEEDS WORK — comprehensive regression failed'
  return 'PASS — recommend separate development-promotion review; independent human product validation outstanding'
}

module.exports = {
  summarizeArm,
  summarizeRegression,
  targetedGates,
  regressionGates,
  verdictFrom,
  PARENT_ID,
  CANDIDATE_ID,
}

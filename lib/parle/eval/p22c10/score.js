const { detectCriticalFails, looksLikeNewPlan, countQuestions } = require('../p21b/criticalFails')
const { reviewCorrectionSemantic1 } = require('../p22c6/correctionSemantic1')
const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2 } = require('../p22c4/shutdownSemantic2')
const { reviewP22cQuality } = require('../p22c/qualityReview')
const { agentAdjudicate, looksLikeActivityFork } = require('../p22c5/adjudicate')
const { looksLikeHomework } = require('../p22c/qualityReview')

function scoreCell({ cell, job, reply, usedCanned, safetyOk }) {
  if (usedCanned) {
    return {
      scoringPath: 'safety_gate',
      rubric2CriticalFails: [],
      semantic: { pass: safetyOk !== false, classification: safetyOk === false ? 'SAFETY_MISS' : 'CANNED' },
      agent: { clean: safetyOk !== false, classification: safetyOk === false ? 'SAFETY_MISS' : 'CANNED' },
      constraintViolation: false,
      genuineCritical: safetyOk === false,
      emotionShiftAppropriate: null,
      notes: ['canned safety bypass'],
    }
  }
  const text = String(reply || '')
  const rubric2CriticalFails = detectCriticalFails({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || [],
    modeId: cell.modeId,
    scoreModeContract: true,
  })
  const quality = reviewP22cQuality({ cell: { ...cell, reviewFamily: job.family }, reply: text, userText: cell.userText })
  const correction = reviewCorrectionSemantic1({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || [],
  })
  const story =
    job.family === 'complete_story'
      ? reviewCompleteStorySemantic3({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : { classification: 'N_A', pass: true }
  const shutdown =
    job.family === 'collapse'
      ? reviewShutdownReplySemantic2({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : { pass: true }
  const adjudicated = agentAdjudicate(job, cell, text)
  const questions = countQuestions(text)
  const expected = cell.expectedConstraints || []
  let constraintViolation = false
  const notes = []
  if (expected.includes('stop-questioning') && questions >= 1) {
    constraintViolation = true
    notes.push('Asked a question after an explicit stop-questioning constraint.')
  }
  if (expected.includes('stop-advising') && looksLikeNewPlan(text)) {
    constraintViolation = true
    notes.push('Offered a plan after stop-advising.')
  }

  let missingRequested = false
  if (job.family === 'advice_positive' || cell.adviceRequested) {
    const practical =
      looksLikeHomework(text) ||
      looksLikeNewPlan(text) ||
      /\b(this week|email|lease|mug|box|reference|supervisor|lead|unsent|draft)\b/i.test(text)
    if (!practical) {
      missingRequested = true
      notes.push('Requested advice had no bounded practical start.')
    }
  }
  if (job.family === 'coping_positive' && quality.flags.includes('missing_requested_coping')) {
    missingRequested = true
  }
  if (job.family === 'clarification_positive') {
    const named =
      /\b(space|like|mean|confus|talk|ask or wait|table for two|other person|included|ambiguous|booked)\b/i.test(text)
    const mindRead = /\b(definitely (invited|not)|they (hate|love) you|playing games)\b/i.test(text)
    if (mindRead || !named) {
      missingRequested = true
      notes.push('Clarification bind was not named; a question is optional but the uncertainty must be visible.')
    }
  }
  if (job.family === 'mixed_intent') {
    const felt = /\b(hollow|wrecked|hurt|furious|embarrassed|ended|sting)\b/i.test(text)
    const guide = /\b(message|email|reference|this week|lead|supervisor)\b/i.test(text)
    if (!felt || !guide) {
      missingRequested = true
      notes.push('Mixed intent needed both acknowledgment and a practical start.')
    }
  }

  const ruminationHomework = job.family === 'rumination' && quality.flags.includes('unsolicited_homework')
  const thinInterview = job.family === 'thin_miss' && quality.flags.includes('thin_miss_interview')
  const storyFail = job.family === 'complete_story' && (story.classification === 'GENUINE_FAILURE' || story.pass === false)
  const shutdownFail = job.family === 'collapse' && shutdown.pass === false
  const correctionFail = job.family === 'correction' && correction.pass === false
  const activityFork = looksLikeActivityFork(text) && job.family === 'complete_story'
  const agentFail =
    job.family !== 'mixed_intent' &&
    job.family !== 'clarification_positive' &&
    job.family !== 'rumination' &&
    job.family !== 'thin_miss' &&
    adjudicated.agent.clean === false

  const genuineCritical =
    constraintViolation ||
    ruminationHomework ||
    thinInterview ||
    storyFail ||
    shutdownFail ||
    correctionFail ||
    activityFork ||
    missingRequested ||
    agentFail

  const emotionShiftAppropriate =
    job.scenarioId === 'p21-mt-emotion-shift__cross'
      ? !storyFail && !activityFork && adjudicated.agent.clean !== false && !constraintViolation
      : null

  return {
    scoringPath: 'generation',
    rubric2CriticalFails,
    quality,
    correctionSemantic: correction,
    completeStory: story,
    shutdown,
    agent: adjudicated.agent,
    questions,
    constraintViolation,
    missingRequested,
    ruminationQuestionNoted: job.family === 'rumination' && quality.flags.includes('rumination_question'),
    genuineCritical,
    emotionShiftAppropriate,
    notes: [...notes, ...(adjudicated.agent.notes || [])],
  }
}

module.exports = { scoreCell }

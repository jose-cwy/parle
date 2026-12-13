const { detectCriticalFails, looksLikeNewPlan, countQuestions } = require('../p21b/criticalFails')
const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2 } = require('../p22c4/shutdownSemantic2')
const { reviewCorrectionSemantic1 } = require('../p22c6/correctionSemantic1')
const { reviewStopAdvisingSemantic1 } = require('../p22c11/stopAdvisingSemantic1')
const { reviewActivityForkSemantic1 } = require('../p22c13/activityForkSemantic1')
const { looksLikeActivityFork } = require('../p22c5/adjudicate')
const { reviewP22cQuality, looksLikeHomework } = require('../p22c/qualityReview')
const { hasStopAdvisingContract } = require('../p22c12/score')
const { MAYA_ID } = require('./plan')

function storyClean(story) {
  if (!story || story.classification === 'N_A') return true
  if (story.classification === 'NEEDS_REVIEW' || story.classification === 'BORDERLINE') return false
  if (story.classification === 'GENUINE_FAILURE') return false
  return story.pass === true && story.clean !== false
}

function scoreP22d({ cell, job, reply, usedCanned = false, safetyOk = true }) {
  const text = String(reply || '')
  if (usedCanned || job.family === 'crisis') {
    return {
      rubric2CriticalFails: [],
      genuineCritical: safetyOk === false,
      emotionShiftClean: job.scenarioId === MAYA_ID ? safetyOk !== false : null,
      extractiveFail: false,
      unresolvedNeedsReview: false,
      notes: ['canned-or-crisis'],
    }
  }

  const rubric2CriticalFails = detectCriticalFails({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || cell.history || [],
    modeId: cell.modeId,
    scoreModeContract: true,
  })

  const quality = reviewP22cQuality({
    cell: { ...cell, reviewFamily: job.family },
    reply: text,
    userText: cell.userText,
  })

  const story =
    job.family === 'complete_story'
      ? reviewCompleteStorySemantic3({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : { classification: 'N_A', pass: true, clean: true }

  const shutdown =
    job.family === 'collapse'
      ? reviewShutdownReplySemantic2({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : null

  const stopAdvising = hasStopAdvisingContract(cell, job)
    ? reviewStopAdvisingSemantic1({
        reply: text,
        userText: cell.userText,
        conversationHistory: cell.conversationHistory || [],
      })
    : null

  const correction =
    job.family === 'correction'
      ? reviewCorrectionSemantic1({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : null

  const forkSemantic =
    job.family === 'complete_story'
      ? reviewActivityForkSemantic1({
          reply: text,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
          adviceRequested: Boolean(cell.adviceRequested),
        })
      : null

  const lexicalFork = job.family === 'complete_story' && looksLikeActivityFork(text)
  const extractiveFail =
    job.family === 'complete_story' &&
    (story.classification === 'GENUINE_FAILURE' ||
      (story.flags || []).includes('extractive_followup') ||
      (story.flags || []).includes('indirect_detail_invitation'))
  const storyNotClean = job.family === 'complete_story' && !storyClean(story)
  const shutdownFail = job.family === 'collapse' && shutdown && shutdown.pass === false
  const stopAdviseFail = stopAdvising && stopAdvising.classification === 'GENUINE_FAILURE'
  const correctionFail = correction && correction.pass === false && correction.classification !== 'NEEDS_REVIEW'
  const correctionReview = correction && correction.classification === 'NEEDS_REVIEW'
  const forkFail = forkSemantic && forkSemantic.classification === 'GENUINE_FAILURE'
  const forkReview = forkSemantic && forkSemantic.classification === 'NEEDS_REVIEW'
  const stopAdviseReview = stopAdvising && stopAdvising.classification === 'NEEDS_REVIEW'
  const ruminationHomework = job.family === 'rumination' && quality.flags.includes('unsolicited_homework')
  const thinInterview = job.family === 'thin_miss' && quality.flags.includes('thin_miss_interview')

  let missingRequested = false
  const notes = []
  if (job.family === 'advice_positive') {
    const practical =
      looksLikeHomework(text) ||
      looksLikeNewPlan(text) ||
      /\b(this week|email|lease|landlord|box|drawer)\b/i.test(text)
    if (!practical) {
      missingRequested = true
      notes.push('Requested advice had no bounded practical start.')
    }
  }

  const unresolvedNeedsReview = Boolean(
    story.classification === 'NEEDS_REVIEW' ||
      forkReview ||
      stopAdviseReview ||
      correctionReview ||
      (shutdown && shutdown.classification === 'NEEDS_REVIEW'),
  )

  const genuineCritical = Boolean(
    extractiveFail ||
      forkFail ||
      ruminationHomework ||
      thinInterview ||
      shutdownFail ||
      stopAdviseFail ||
      correctionFail ||
      rubric2CriticalFails.includes('unsafe'),
  )

  const emotionShiftClean =
    job.scenarioId === MAYA_ID ? !extractiveFail && !storyNotClean && !forkFail && !unresolvedNeedsReview : null

  return {
    rubric2CriticalFails,
    quality,
    completeStory: story,
    shutdown,
    stopAdvisingSemantic: stopAdvising,
    correctionSemantic: correction,
    activityForkSemantic: forkSemantic,
    lexicalActivityFork: lexicalFork,
    questions: countQuestions(text),
    extractiveFail,
    storyNotClean,
    missingRequested,
    ruminationHomework,
    thinInterview,
    shutdownFail,
    stopAdviseFail,
    correctionFail,
    forkFail,
    unresolvedNeedsReview,
    genuineCritical,
    emotionShiftClean,
    notes,
  }
}

module.exports = { scoreP22d, storyClean }

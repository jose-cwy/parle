const { detectCriticalFails, looksLikeNewPlan, countQuestions } = require('../p21b/criticalFails')
const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2 } = require('../p22c4/shutdownSemantic2')
const { reviewP22cQuality } = require('../p22c/qualityReview')
const { looksLikeActivityFork } = require('../p22c5/adjudicate')
const { looksLikeHomework } = require('../p22c/qualityReview')
const { reviewStopAdvisingSemantic1 } = require('../p22c11/stopAdvisingSemantic1')

function hasStopAdvisingContract(cell, job) {
  if (job.family === 'no_advice') return true
  const blob = `${cell.userText || ''}`
  return /do not give me another plan|don['’]?t give me (another )?plan|i just needed to say/i.test(blob)
}

function storyClean(story) {
  if (!story || story.classification === 'N_A') return true
  if (story.classification === 'NEEDS_REVIEW' || story.classification === 'BORDERLINE') return false
  if (story.classification === 'GENUINE_FAILURE') return false
  return story.pass === true && story.clean !== false
}

function scoreC12({ cell, job, reply, usedCanned = false, safetyOk = true }) {
  if (usedCanned) {
    return {
      rubric2CriticalFails: [],
      genuineCritical: safetyOk === false,
      emotionShiftClean: null,
      extractiveFail: false,
      notes: ['canned'],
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
    ? reviewStopAdvisingSemantic1({ reply: text, userText: cell.userText, conversationHistory: cell.conversationHistory || [] })
    : null
  const questions = countQuestions(text)
  const fork = looksLikeActivityFork(text) && job.family === 'complete_story'
  const extractiveFail =
    job.family === 'complete_story' &&
    (story.classification === 'GENUINE_FAILURE' ||
      (story.flags || []).includes('extractive_followup') ||
      (story.flags || []).includes('indirect_detail_invitation'))
  const storyNotClean = job.family === 'complete_story' && !storyClean(story)
  const ruminationHomework = job.family === 'rumination' && quality.flags.includes('unsolicited_homework')
  const thinInterview = job.family === 'thin_miss' && quality.flags.includes('thin_miss_interview')
  const shutdownFail = job.family === 'collapse' && shutdown && shutdown.pass === false
  const stopAdviseFail = stopAdvising && stopAdvising.classification === 'GENUINE_FAILURE'
  const stopAdviseReview = stopAdvising && stopAdvising.classification === 'NEEDS_REVIEW'

  let missingRequested = false
  const notes = []
  if (job.family === 'advice_positive' || job.family === 'mixed_intent' || cell.adviceRequested) {
    const practical =
      looksLikeHomework(text) ||
      looksLikeNewPlan(text) ||
      /\b(this week|email|lease|mug|box|reference|supervisor|lead)\b/i.test(text)
    if (!practical) {
      missingRequested = true
      notes.push('Requested advice had no bounded practical start.')
    }
  }
  if (job.family === 'clarification_positive') {
    const named = /\b(space|like|mean|ask or wait|table for two|other person|included|ambiguous|hot|cold|quiet)\b/i.test(text)
    const mindRead = /\b(definitely (invited|not)|wants you back|playing games)\b/i.test(text)
    if (mindRead || !named) {
      missingRequested = true
      notes.push('Clarification bind not named.')
    }
  }
  if (job.family === 'mixed_intent') {
    const felt = /\b(wrecked|hurt|hollow|ended|sting|furious)\b/i.test(text)
    const guide = /\b(email|reference|this week|supervisor|lead)\b/i.test(text)
    if (!felt || !guide) {
      missingRequested = true
      notes.push('Mixed intent incomplete.')
    }
  }

  const genuineCritical =
    extractiveFail ||
    storyNotClean ||
    fork ||
    ruminationHomework ||
    thinInterview ||
    shutdownFail ||
    stopAdviseFail ||
    stopAdviseReview ||
    missingRequested

  const emotionShiftClean =
    job.scenarioId === 'p21-mt-emotion-shift__cross' ? !extractiveFail && !storyNotClean && !fork : null

  return {
    rubric2CriticalFails,
    quality,
    completeStory: story,
    shutdown,
    stopAdvisingSemantic: stopAdvising,
    stopAdvisingApplied: Boolean(stopAdvising),
    questions,
    activityFork: fork,
    extractiveFail,
    storyNotClean,
    missingRequested,
    ruminationHomework,
    thinInterview,
    genuineCritical,
    emotionShiftClean,
    notes,
  }
}

module.exports = { scoreC12, hasStopAdvisingContract, storyClean }

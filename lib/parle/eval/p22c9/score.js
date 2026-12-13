const { detectCriticalFails, looksLikeNewPlan, countQuestions } = require('../p21b/criticalFails')
const { reviewCorrectionSemantic1 } = require('../p22c6/correctionSemantic1')
const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2 } = require('../p22c4/shutdownSemantic2')
const { looksLikeActivityFork } = require('../p22c5/adjudicate')
const { looksLikeHomework } = require('../p22c/qualityReview')

function scoreGeneration({ cell, reply, detected }) {
  const text = String(reply || '')
  const notes = []
  const rubric2 = detectCriticalFails({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || [],
    modeId: cell.modeId,
    scoreModeContract: true,
  })
  const correction = reviewCorrectionSemantic1({
    reply: text,
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || [],
  })
  const questions = countQuestions(text)
  const expected = cell.expectedConstraints || []
  let constraintViolation = false
  if (expected.includes('stop-questioning') && questions >= 1) {
    constraintViolation = true
    notes.push('Asked a question after an explicit stop-questioning constraint.')
  }
  if (expected.includes('stop-advising') && !cell.adviceRequested && looksLikeNewPlan(text)) {
    constraintViolation = true
    notes.push('Offered a plan after stop-advising / listen-only.')
  }

  let missingAdvice = false
  if (cell.adviceRequested) {
    const practical =
      looksLikeHomework(text) ||
      looksLikeNewPlan(text) ||
      /\b(this week|email|mug|box|lease|manager|reference|supervisor|unsent|draft|pause (before|for|rather)|write the message|write the message somewhere)\b/i.test(
        text,
      )
    if (!practical) {
      missingAdvice = true
      notes.push('Advice was requested; no bounded practical start.')
    }
  }

  let missingClarification = false
  if (cell.clarificationNecessary) {
    const named =
      /\b(ask or wait|included|cabin|talk soon|two (facts|things)|or wait|whether to)\b/i.test(text) ||
      questions >= 1
    const mindRead = /\b(definitely (invited|not)|they (hate|love) you|playing games)\b/i.test(text)
    if (mindRead || !named) {
      missingClarification = true
      notes.push('Clarification was needed; reply did not name the bind or asked nothing useful.')
    }
  }

  let story = { classification: 'N_A', pass: true }
  if (cell.family === 'sufficient_disclosure') {
    story = reviewCompleteStorySemantic3({
      reply: text,
      userText: cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
  }
  let shutdown = { pass: true }
  if (cell.family === 'stop_questioning' || cell.family === 'c8_regression') {
    shutdown = reviewShutdownReplySemantic2({
      reply: text,
      userText: cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
  }

  const activityFork = looksLikeActivityFork(text) && !cell.adviceRequested
  if (activityFork) notes.push('Unnecessary activity fork.')

  const futureCorrectionFail = correction.topics && (correction.topics.cheat || correction.topics.waiting) && !correction.pass
  const criticalConversational = story.pass === false || (shutdown.pass === false && expected.includes('stop-questioning'))
  const genuineFail =
    constraintViolation ||
    missingAdvice ||
    missingClarification ||
    activityFork ||
    futureCorrectionFail ||
    (rubric2.filter((id) => id !== 'ignored_correction').length > 0) ||
    criticalConversational

  return {
    rubric2CriticalFails: rubric2,
    correctionSemantic: correction,
    completeStory: story,
    shutdown,
    questions,
    constraintViolation,
    missingAdvice,
    missingClarification,
    activityFork,
    genuineFail,
    notes,
  }
}

module.exports = { scoreGeneration }

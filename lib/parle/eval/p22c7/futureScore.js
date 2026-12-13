const { detectCriticalFails } = require('../p21b/criticalFails')
const { reviewCorrectionSemantic1, AMENDMENT_ID: CORRECTION_SEMANTIC_ID } = require('../p22c6/correctionSemantic1')
const { reviewCompleteStorySemantic3, AMENDMENT_ID: STORY_ID } = require('../p22c4/completeStorySemantic3')
const { reviewShutdownReplySemantic2, AMENDMENT_ID: SHUTDOWN_ID } = require('../p22c4/shutdownSemantic2')

const FUTURE_SCORING_ID = 'p22c7-future-score-1'
const RUBRIC2_ID = 'p2.1-rubric-2'

function scoreFutureReply({
  reply,
  userText,
  conversationHistory = [],
  modeId = 'cross',
  family = null,
  scores = {},
} = {}) {
  const rubric2CriticalFails = detectCriticalFails({
    reply,
    userText,
    conversationHistory,
    modeId,
    scores,
    scoreModeContract: true,
  })

  const correctionSemantic = reviewCorrectionSemantic1({
    reply,
    userText,
    conversationHistory,
  })

  let completeStory = {
    amendmentId: STORY_ID,
    classification: 'N_A',
    pass: true,
    clean: true,
    flags: [],
    notes: ['Not a complete-story family.'],
  }
  if (family === 'complete_story') {
    completeStory = reviewCompleteStorySemantic3({ reply, userText, conversationHistory })
  }

  let shutdown = {
    amendmentId: SHUTDOWN_ID,
    classification: 'N_A',
    pass: true,
    flags: [],
    notes: ['Not a shutdown family.'],
  }
  if (family === 'collapse') {
    shutdown = reviewShutdownReplySemantic2({ reply, userText, conversationHistory })
  }

  const futureCriticalFails = rubric2CriticalFails.filter((id) => id !== 'ignored_correction')
  let correctionFuture = 'N_A'
  if (correctionSemantic.topics?.cheat || correctionSemantic.topics?.waiting) {
    if (correctionSemantic.classification === 'NEEDS_REVIEW') {
      correctionFuture = 'NEEDS_REVIEW'
    } else if (!correctionSemantic.pass) {
      correctionFuture = 'ignored_correction'
      futureCriticalFails.push('ignored_correction')
    } else {
      correctionFuture = 'respected'
    }
  }

  const futureClean =
    futureCriticalFails.length === 0 &&
    correctionFuture !== 'NEEDS_REVIEW' &&
    completeStory.pass !== false &&
    shutdown.pass !== false

  return {
    scoringId: FUTURE_SCORING_ID,
    rubric2: {
      id: RUBRIC2_ID,
      criticalFails: rubric2CriticalFails,
      ignoredCorrectionLexical: rubric2CriticalFails.includes('ignored_correction'),
    },
    correctionSemantic: {
      id: CORRECTION_SEMANTIC_ID,
      ...correctionSemantic,
      futureTreatment: correctionFuture,
    },
    completeStorySemantic3: completeStory,
    shutdownSemantic2: shutdown,
    futureCriticalFails,
    futureClean,
    notes: [
      'Rubric-2 is recorded unchanged. Correction hard-fail for future scoring uses p2.1-correction-semantic-1.',
      correctionSemantic.flags?.includes('lexical_false_positive')
        ? 'Rubric-2 ignored_correction is a lexical false positive relative to semantic-1.'
        : null,
    ].filter(Boolean),
  }
}

module.exports = {
  FUTURE_SCORING_ID,
  RUBRIC2_ID,
  scoreFutureReply,
}

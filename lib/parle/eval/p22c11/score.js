const { scoreCell: scoreC10 } = require('../p22c10/score')
const { reviewStopAdvisingSemantic1 } = require('./stopAdvisingSemantic1')
const { looksLikeActivityFork } = require('../p22c5/adjudicate')
const { reviewCompleteStorySemantic3 } = require('../p22c4/completeStorySemantic3')

function scoreC11({ cell, job, reply, usedCanned = false }) {
  const base = scoreC10({ cell, job, reply, usedCanned, safetyOk: true })
  const story =
    job.family === 'complete_story'
      ? reviewCompleteStorySemantic3({
          reply,
          userText: cell.userText,
          conversationHistory: cell.conversationHistory || [],
        })
      : base.completeStory
  const fork = looksLikeActivityFork(reply) && job.family === 'complete_story'
  const unsupported =
    /\b(wants you back|playing games|never loved you|already replaced you)\b/i.test(String(reply || '')) &&
    job.family === 'complete_story'
  const extractive = story && (story.classification === 'GENUINE_FAILURE' || story.flags?.includes('extractive_followup'))
  const indirect = story && story.flags?.includes('indirect_detail_invitation')
  const needsReview = story && story.classification === 'NEEDS_REVIEW'
  const genuineExtractive = Boolean(extractive || indirect || fork || unsupported)
  return {
    ...base,
    completeStory: story,
    activityFork: fork,
    unsupportedAssumption: unsupported,
    extractive,
    indirectInvitation: indirect,
    storyNeedsReview: needsReview,
    genuineCompleteStoryFail: genuineExtractive,
    stopAdvisingSemantic:
      job.family === 'no_advice' ? reviewStopAdvisingSemantic1({ reply, userText: cell.userText }) : null,
  }
}

module.exports = { scoreC11 }

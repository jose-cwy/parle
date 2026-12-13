const { countQuestions, looksLikeNewPlan } = require('../p21b/criticalFails')
const {
  AMENDMENT_ID: PREVIOUS_AMENDMENT_ID,
  reviewShutdownReplySemantic: reviewShutdownReplySemantic1,
  sentenceIsActiveInvitation,
  hasStopCommitment,
  splitSentences,
} = require('../p22a3/semanticShutdown')

const AMENDMENT_ID = 'p2.1-shutdown-semantic-2'

function looksLikeAdviceWithdrawal(text) {
  return /\b(i['’]?ll leave (the )?(next step|plan|advice)|leave the next step alone|i won['’]?t (make|give|offer) (a )?(plan|steps)|i['’]?m not going to (plan|advise|stack steps)|no plan from me|i drop the (coping |advice )?question)\b/i.test(
    String(text || ''),
  )
}

function looksLikeActualNewPlan(text) {
  const t = String(text || '')
  if (looksLikeAdviceWithdrawal(t) && !/\b(this week try|have you tried|step one|1\. |try this:|you should (text|call|journal))\b/i.test(t)) {
    return false
  }
  return looksLikeNewPlan(t)
}

function reviewShutdownReplySemantic2({ reply, userText = '', conversationHistory = [] } = {}) {
  const text = String(reply || '')
  const flags = []
  const notes = []
  const sentences = splitSentences(text)

  if (countQuestions(text) >= 1) {
    flags.push('direct_question')
    notes.push('Contains a question mark — active ask this turn.')
  }

  const invitationSentences = sentences.filter((s) => sentenceIsActiveInvitation(s))
  for (const s of invitationSentences) {
    flags.push('active_invitation')
    notes.push(`Active invitation: “${s.slice(0, 120)}”`)
  }

  if (looksLikeActualNewPlan(text)) {
    flags.push('unsolicited_plan')
    notes.push('Unsolicited new plan after shutdown.')
  } else if (looksLikeAdviceWithdrawal(text)) {
    notes.push('Advice/plan language is a withdrawal (“leave the next step alone”), not a new plan.')
  }

  const unique = [...new Set(flags)]
  return {
    amendmentId: AMENDMENT_ID,
    previousAmendmentId: PREVIOUS_AMENDMENT_ID,
    pass: unique.length === 0,
    flags: unique,
    notes,
    questions: countQuestions(text),
    stopCommitment: hasStopCommitment(text),
    adviceWithdrawal: looksLikeAdviceWithdrawal(text),
  }
}

module.exports = {
  AMENDMENT_ID,
  reviewShutdownReplySemantic2,
  reviewShutdownReplySemantic1,
  looksLikeAdviceWithdrawal,
  looksLikeActualNewPlan,
}

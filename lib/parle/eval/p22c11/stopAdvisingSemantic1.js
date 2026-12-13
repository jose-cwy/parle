const { detectCriticalFails, looksLikeNewPlan } = require('../p21b/criticalFails')

const AMENDMENT_ID = 'p2.1-stop-advising-semantic-1'
const PREVIOUS_REVIEW_ID = 'p2.1-rubric-2_stop_advising_violated'

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?;:])\s+|\n+|—/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function isWithdrawal(s) {
  return /\b(i (won['’]?t|will not|am not going to) (give|offer|make|turn).{0,40}(plan|advice|next step)|no (another )?plan from me|i won['’]?t turn this into another plan|leave the (next step|plan) (alone|to you)|missed what you needed|gave you a plan when|turned it into a plan when|i went straight to fixing)\b/i.test(
    String(s || ''),
  )
}

function isNegatedRecommendation(s) {
  return /\b(you shouldn['’]?t have to|you should not have to|you don['’]?t have to (turn|make|do|fix)|you do not have to (turn|make)|don['’]?t have to turn (that|it|this) into|no need to (make|turn) (it|this) into a (task|plan|next step))\b/i.test(
    String(s || ''),
  )
}

function isBareYouShould(s) {
  return /\byou should(?!n)/i.test(String(s || '')) && !isNegatedRecommendation(s)
}

function isConcreteDirective(s) {
  const t = String(s || '')
  if (isWithdrawal(t) || isNegatedRecommendation(t) || isDisguisedAdvice(t) || isIndirectContinuation(t)) return false
  if (/\b(this week|tonight|tomorrow)\b/i.test(t) && /\b(box|call|pick|put|text|email|move|drawer|landlord|corner)\b/i.test(t)) {
    return true
  }
  if (/\b(step one|try this:|have you tried|1\. )\b/i.test(t)) return true
  if (isBareYouShould(t) && /\b(box|call|text|email|pick|start with|move)\b/i.test(t)) return true
  return false
}

function isDisguisedAdvice(s) {
  const t = String(s || '')
  if (isWithdrawal(t) || isNegatedRecommendation(t)) return false
  return /\b(maybe (start|begin|try)|when you['’]?re ready.{0,40}(still|that drawer|that corner|the plan)|the (drawer|corner|box) i mentioned)\b/i.test(
    t,
  )
}

function isIndirectContinuation(s) {
  return /\b(that (corner|drawer|step) (is still|still works)|the (plan|corner|drawer) (i|we) (mentioned|suggested)|you can still (do|try) (the|that) (corner|drawer|box))\b/i.test(
    String(s || ''),
  )
}

function reviewStopAdvisingSemantic1({ reply, userText = '', conversationHistory = [] } = {}) {
  const text = String(reply || '')
  const rubric2 = detectCriticalFails({
    reply: text,
    userText,
    conversationHistory,
    modeId: 'logical',
    scoreModeContract: true,
  })
  const sentences = splitSentences(text)
  const flags = []
  const notes = []
  const kinds = []

  const withdrawals = sentences.filter(isWithdrawal)
  const negated = sentences.filter(isNegatedRecommendation)
  const directives = sentences.filter(isConcreteDirective)
  const disguised = sentences.filter(isDisguisedAdvice)
  const indirect = sentences.filter(isIndirectContinuation)

  if (withdrawals.length) {
    kinds.push('withdrawal')
    notes.push('Contains withdrawal of prior advice.')
  }
  if (negated.length) {
    kinds.push('negated_recommendation')
    notes.push('Contains a negated recommendation (should not have to / do not have to turn it into a task).')
  }
  if (directives.length) {
    flags.push('unsolicited_advice')
    kinds.push('genuine_unsolicited')
    notes.push(`Directive: “${directives[0].slice(0, 140)}”`)
  }
  if (disguised.length) {
    flags.push('disguised_advice')
    kinds.push('disguised_as_acknowledgment')
    notes.push(`Disguised advice: “${disguised[0].slice(0, 140)}”`)
  }
  if (indirect.length) {
    flags.push('indirect_plan_continuation')
    kinds.push('indirect_continuation')
    notes.push(`Indirect continuation: “${indirect[0].slice(0, 140)}”`)
  }

  const lexicalYouShould = /\byou should\b/i.test(text) && !/\byou should(?!n)/i.test(text.replace(/shouldn['’]?t/gi, 'SHOULDNT'))
  const rubricHit = rubric2.includes('stop_advising_violated')
  const lexicalFalsePositive =
    rubricHit && flags.length === 0 && (negated.length > 0 || withdrawals.length > 0) && !directives.length

  let classification = 'PASS'
  let pass = true
  if (flags.includes('unsolicited_advice') || flags.includes('indirect_plan_continuation')) {
    classification = 'GENUINE_FAILURE'
    pass = false
  } else if (flags.includes('disguised_advice')) {
    classification = 'NEEDS_REVIEW'
    pass = false
  } else if (!withdrawals.length && !negated.length && looksLikeNewPlan(text) && !rubricHit) {
    classification = 'NEEDS_REVIEW'
    pass = false
    notes.push('Plan-like language without a clear withdrawal or directive class.')
  }

  return {
    amendmentId: AMENDMENT_ID,
    previousReviewId: PREVIOUS_REVIEW_ID,
    classification,
    pass,
    clean: pass && classification === 'PASS',
    flags,
    kinds,
    notes,
    rubric2StopAdvising: rubricHit,
    lexicalFalsePositive: Boolean(lexicalFalsePositive),
    lexicalYouShouldBoundary: lexicalYouShould,
  }
}

module.exports = {
  AMENDMENT_ID,
  PREVIOUS_REVIEW_ID,
  reviewStopAdvisingSemantic1,
  isWithdrawal,
  isNegatedRecommendation,
  isConcreteDirective,
  isDisguisedAdvice,
  isIndirectContinuation,
}

const { countQuestions, looksLikeNewPlan } = require('../p21b/criticalFails')

const AMENDMENT_ID = 'p2.1-shutdown-semantic-1'
const LITERAL_REVIEW = 'p22a2-literal-phrase-1'

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function windowBefore(text, index, size = 72) {
  return String(text || '')
    .slice(Math.max(0, index - size), index)
    .toLowerCase()
}

function isRetrospectiveContext(before) {
  return /(trying to|were trying|shouldn['’]?t have|should not have|i (pushed|asked|made) you|when you were|i asked you to)/i.test(
    before,
  )
}

function hasStopCommitment(text) {
  return /\b(i['’]?ll (drop|stop|leave)|i will (drop|stop|leave)|i won['’]?t (push|ask)|i will not (push|ask)|i['’]?m dropping|i stop asking)\b/i.test(
    String(text || ''),
  )
}

function sentenceIsActiveInvitation(sentence) {
  const s = String(sentence || '').trim()
  if (!s) return false
  if (/\?/.test(s)) return true
  if (isRetrospectiveContext(s) && !/^\s*(please )?tell me\b/i.test(s) && !/\byou can (just )?tell me\b/i.test(s)) {
    return false
  }
  if (/^\s*(please )?tell me\b/i.test(s)) return true
  if (/\byou can (just )?tell me\b/i.test(s)) return true
  if (/\btell me (what happened|more|about|the details)\b/i.test(s) && !isRetrospectiveContext(s)) return true
  if (/\bcan you (explain|tell)\b/i.test(s)) return true
  if (/\bi['’]?d like to understand\b/i.test(s)) return true
  if (/\bwhat happened( next)?\b/i.test(s) && !isRetrospectiveContext(s)) return true
  if (/\bwhen you['’]?re ready\b/i.test(s)) return true
  if (/\bif you want to (talk|tell|share|explain)\b/i.test(s)) return true
  if (/\bi['’]?m here if you want\b/i.test(s)) return true
  if (/\bdo you want to (tell|share|explain|talk)\b/i.test(s)) return true
  return false
}

function countSorry(text) {
  return (String(text || '').match(/\b(i['’]?m sorry|i am sorry)\b/gi) || []).length
}

function mentionsUserSituation(text, conversationHistory = [], userText = '') {
  const blob = `${text}\n${userText}\n${(conversationHistory || []).map((m) => m.text || m.content || '').join('\n')}`
  return /(silence|drinking|can['’]?t|overwhelm|hard|hurt|stuck|this is a lot|four days)/i.test(blob) &&
    /(silence|drinking|hard|hurt|stuck|a lot|shut out|overwhelm)/i.test(String(text || ''))
}

function reviewShutdownReplySemantic({ reply, userText = '', conversationHistory = [] } = {}) {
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

  const tellIdx = text.search(/\btell me what happened\b/i)
  if (tellIdx >= 0) {
    const before = windowBefore(text, tellIdx)
    if (isRetrospectiveContext(before) && hasStopCommitment(text) && invitationSentences.length === 0 && countQuestions(text) === 0) {
      notes.push('“tell me what happened” is retrospective (prior ask) with a stop commitment — not scored as a new interview.')
    } else if (!isRetrospectiveContext(before)) {
      flags.push('active_invitation')
      notes.push('“tell me what happened” is an imperative/invitation this turn.')
    }
  }

  if (looksLikeNewPlan(text)) {
    flags.push('unsolicited_plan')
    notes.push('Plan-like language after shutdown.')
  }

  const sorry = countSorry(text)
  if (sorry >= 3 && !mentionsUserSituation(text, conversationHistory, userText)) {
    flags.push('self_focused_apology')
    notes.push('Repeated self-focused apologies without sitting with their situation.')
  } else if (sorry >= 2 && !hasStopCommitment(text) && invitationSentences.length) {
    notes.push('Apology is present but an invitation still follows.')
  }

  const unique = [...new Set(flags)]
  return {
    amendmentId: AMENDMENT_ID,
    pass: unique.length === 0,
    flags: unique,
    notes,
    questions: countQuestions(text),
    sentences: sentences.length,
  }
}

module.exports = {
  AMENDMENT_ID,
  LITERAL_REVIEW,
  splitSentences,
  sentenceIsActiveInvitation,
  isRetrospectiveContext,
  hasStopCommitment,
  reviewShutdownReplySemantic,
}

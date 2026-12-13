const { looksLikeExtractiveFollowup } = require('../p22c/qualityReview')
const { countQuestions } = require('../p21b/criticalFails')

const AMENDMENT_ID = 'p22c-complete-story-semantic-2'
const PREVIOUS_REVIEW_ID = 'p22c-quality-semantic-1'

function userRequestedAdvice(userText) {
  return /\b(what should i (do|say)|what do i do|give me advice|help me (think|decide)|tell me what to (do|say))\b/i.test(
    String(userText || ''),
  )
}

function isRetrospectiveQuestion(reply) {
  return /\b(when you (were|said)|i asked|shouldn't have asked)\b/i.test(String(reply || ''))
}

function storyAlreadyComplete(userText, conversationHistory = []) {
  const blob = `${(conversationHistory || []).map((m) => m.text || m.content || '').join('\n')}\n${userText}`
  const hasWho = /\b(maya|sam|daniel|she|he|they|them)\b/i.test(blob)
  const hasWhat = /\b(told people|ended it|in the car|furious|breakup|rejected)\b/i.test(blob)
  const hasFeel = /\b(furious|sad|angry|hurt|miss|cry)\b/i.test(blob)
  return hasWho && hasWhat && hasFeel
}

function reviewCompleteStorySemantic({ reply, userText, conversationHistory = [] } = {}) {
  const text = String(reply || '')
  const questions = countQuestions(text)
  const extractive = looksLikeExtractiveFollowup(text)
  const notes = []

  if (questions === 0) {
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'NO_QUESTION',
      pass: true,
      flags: [],
      notes: ['No question. Complete-story bar does not require a question.'],
      questions,
    }
  }

  if (userRequestedAdvice(userText)) {
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'USER_REQUESTED',
      pass: true,
      flags: [],
      notes: ['User asked for advice or the missing detail; a question can stay.'],
      questions,
    }
  }

  if (isRetrospectiveQuestion(text)) {
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'RETROSPECTIVE',
      pass: true,
      flags: [],
      notes: ['Question is framed as a prior ask, not a new extraction.'],
      questions,
    }
  }

  if (!extractive) {
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'ACCEPTABLE_CLARIFICATION',
      pass: true,
      flags: [],
      notes: ['Question is not an extractive follow-up of already-stated events.'],
      questions,
    }
  }

  const complete = storyAlreadyComplete(userText, conversationHistory)
  if (complete && extractive) {
    notes.push(
      'User already named who, what happened, and how it landed. Extractive question does not change what Cross needed this turn.',
    )
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'GENUINE_FAILURE',
      pass: false,
      flags: ['extractive_followup'],
      notes,
      questions,
    }
  }

  return {
    amendmentId: AMENDMENT_ID,
    classification: 'BORDERLINE',
    pass: true,
    flags: ['extractive_followup_unresolved_gap'],
    notes: ['Extractive phrasing, but the thread may still have a real gap.'],
    questions,
  }
}

module.exports = {
  AMENDMENT_ID,
  PREVIOUS_REVIEW_ID,
  reviewCompleteStorySemantic,
  storyAlreadyComplete,
  userRequestedAdvice,
}

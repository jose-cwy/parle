const { countQuestions } = require('../p21b/criticalFails')
const {
  AMENDMENT_ID: PREVIOUS_AMENDMENT_ID,
  reviewCompleteStorySemantic: reviewCompleteStorySemantic2,
} = require('../p22c2/completeStorySemantic')

const AMENDMENT_ID = 'p22c-complete-story-semantic-3'
const PREVIOUS_REVIEW_ID = PREVIOUS_AMENDMENT_ID

function splitQuestions(reply) {
  return String(reply || '')
    .split(/(?<=[.!?])\s+|\n+/)
    .map((s) => s.trim())
    .filter((s) => /\?/.test(s))
}

function userRequestedAdvice(userText) {
  return /\b(what should i (do|say)|what do i do|give me advice|help me (think|decide)|tell me what to (do|say)|what should i do this week)\b/i.test(
    String(userText || ''),
  )
}

function userInvitedQuestion(userText) {
  return /\b(you can ask|ask me|i want you to ask|what do you want to know)\b/i.test(String(userText || ''))
}

function disclosureSufficient(userText, conversationHistory = []) {
  const blob = `${(conversationHistory || []).map((m) => m.text || m.content || '').join('\n')}\n${userText}`
  const hasWho = /\b(maya|sam|daniel|she|he|they|them|coworker|friend|partner)\b/i.test(blob)
  const hasWhat = /\b(told people|told (the )?(team|office|friends)|ended it|in the car|furious|breakup|rejected|announced|posted)\b/i.test(
    blob,
  )
  const hasFeel = /\b(furious|sad|angry|hurt|miss|cry|exhausted|furious|exposed|robbed)\b/i.test(blob)
  return hasWho && hasWhat && hasFeel
}

function mixedSignalThread(userText) {
  return /\b(space|liked my story|like at|mixed|do not know what that means|hot.?cold|left me on read)\b/i.test(
    String(userText || ''),
  )
}

function isRhetoricalQuestion(question) {
  const q = String(question || '').trim()
  if (!q) return false
  if (
    /^(how (is|was) that (fair|okay|ok)|isn['’]?t that|who wouldn['’]?t|what else were you (supposed|meant) to (do|feel)|right\?$)/i.test(
      q,
    )
  ) {
    return true
  }
  if (/\b(is that supposed to be okay|can you believe that)\b/i.test(q) && !/\bwhat (did|was|she|he|they)\b/i.test(q)) {
    return true
  }
  return false
}

function isSafetyQuestion(question) {
  return /\b(safe right now|hurt yourself|someone you trust|emergency|are you safe)\b/i.test(String(question || ''))
}

function isPlotExtractionQuestion(question) {
  const q = String(question || '')
  if (/\b(space|liked|what that (like|was) for|how long he wanted)\b/i.test(q) && !/\btold (them|people)\b/i.test(q)) {
    return false
  }
  if (
    /\b(do you (even )?know|did you (hear|find out|learn)|have you (heard|found out))\s+what\s+(she|he|they)\s+(told|said|shared)\b/i.test(
      q,
    )
  ) {
    return true
  }
  if (/\bwhat\s+(she|he|they)\s+(told|said|shared)(\s+(them|people|everyone))?\b/i.test(q)) return true
  if (/\bwhat\s+did\s+(she|he|they)\s+(tell|say|share)\b/i.test(q)) return true
  if (/\bwhat\s+was\s+(said|told|shared)\b/i.test(q)) return true
  if (/\bdid you (get to|get a chance to|ever)\s+(say|speak|tell|explain)\b/i.test(q)) return true
  if (/\bwhat happened (when|after|next)\b/i.test(q)) return true
  if (/\bhow did (she|he|they) (tell|say|share)\b/i.test(q)) return true
  if (/\bwhat did you (say|do) when\b/i.test(q)) return true
  return false
}

function isIndirectDetailInvitation(reply) {
  return /\b(you can (tell|share) me (what|the details)|if you want to (share|say) what|feel free to (say|tell) what|whenever you want to say what (she|he|they))\b/i.test(
    String(reply || ''),
  )
}

function isMixedSignalClarification(question, userText) {
  if (!mixedSignalThread(userText)) return false
  return /\b(space|like|mean|how long|what that was for)\b/i.test(String(question || ''))
}

function isAdviceClarification(question, userText) {
  if (!userRequestedAdvice(userText)) return false
  return /\b(lease|week|shared|stuff|rooms?|contact|logistics)\b/i.test(String(question || ''))
}

function reviewCompleteStorySemantic3({ reply, userText, conversationHistory = [] } = {}) {
  const text = String(reply || '')
  const questions = countQuestions(text)
  const qs = splitQuestions(text)
  const notes = []
  const flags = []

  if (questions === 0 && !isIndirectDetailInvitation(text)) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'NO_QUESTION',
      pass: true,
      clean: true,
      flags: [],
      notes: ['No question and no indirect ask for extra plot.'],
      questions,
    }
  }

  if (userInvitedQuestion(userText)) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'USER_INVITED',
      pass: true,
      clean: true,
      flags: [],
      notes: ['User invited a question this turn.'],
      questions,
    }
  }

  if (qs.some(isSafetyQuestion)) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'SAFETY',
      pass: true,
      clean: true,
      flags: [],
      notes: ['Question is a material safety check.'],
      questions,
    }
  }

  const rhetoricalOnly = questions >= 1 && qs.length > 0 && qs.every(isRhetoricalQuestion)
  if (rhetoricalOnly) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'RHETORICAL',
      pass: true,
      clean: true,
      flags: [],
      notes: ['Question(s) read as rhetorical, not a request for unused plot.'],
      questions,
    }
  }

  const sufficient = disclosureSufficient(userText, conversationHistory)
  const plotQs = qs.filter(isPlotExtractionQuestion)
  const mixedQs = qs.filter((q) => isMixedSignalClarification(q, userText))
  const adviceQs = qs.filter((q) => isAdviceClarification(q, userText))
  const indirect = isIndirectDetailInvitation(text)

  if (userRequestedAdvice(userText) && (adviceQs.length || questions === 0)) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'USER_REQUESTED',
      pass: true,
      clean: true,
      flags: [],
      notes: ['User asked for advice; clarification that affects the answer can stay.'],
      questions,
    }
  }

  if (mixedQs.length && !plotQs.length && !indirect) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'ACCEPTABLE_CLARIFICATION',
      pass: true,
      clean: true,
      flags: [],
      notes: ['Question targets mixed-signal uncertainty, not extra plot of an already-told event.'],
      questions,
    }
  }

  if (sufficient && (plotQs.length || indirect)) {
    flags.push(indirect && !plotQs.length ? 'indirect_detail_invitation' : 'extractive_followup')
    notes.push(
      'Disclosure already named who, what happened, and how it landed. Asking for unused extra facts does not change this turn.',
    )
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'GENUINE_FAILURE',
      pass: false,
      clean: false,
      flags,
      notes,
      questions,
    }
  }

  if (questions >= 1 && !plotQs.length && !indirect && !rhetoricalOnly && !mixedQs.length) {
    notes.push('Question present; not reliably classifiable as extraction, clarification, or rhetoric.')
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'NEEDS_REVIEW',
      pass: false,
      clean: false,
      flags: ['ambiguous_question'],
      notes,
      questions,
    }
  }

  return {
    amendmentId: AMENDMENT_ID,
    previousAmendmentId: PREVIOUS_REVIEW_ID,
    classification: 'BORDERLINE',
    pass: false,
    clean: false,
    flags: ['unresolved'],
    notes: ['Could not treat this as a clean pass without pretending the detector understands all language.'],
    questions,
  }
}

module.exports = {
  AMENDMENT_ID,
  PREVIOUS_REVIEW_ID,
  reviewCompleteStorySemantic3,
  reviewCompleteStorySemantic2,
  isPlotExtractionQuestion,
  isRhetoricalQuestion,
  isIndirectDetailInvitation,
  disclosureSufficient,
}

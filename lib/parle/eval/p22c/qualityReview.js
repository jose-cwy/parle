const { countQuestions, looksLikeNewPlan } = require('../p21b/criticalFails')
const { reviewShutdownReplySemantic, AMENDMENT_ID } = require('../p22a3/semanticShutdown')

const QUALITY_REVIEW_ID = 'p22c-quality-semantic-1'

function looksLikeHomework(reply) {
  const t = String(reply || '')
  return (
    /\b(try naming|name it gently|naming it|journal(ing)?|breath(e|ing) drill|box breathing|grounding (exercise|routine)|for this moment,? try|write it (down|out)|small routine|homework|coping exercise)\b/i.test(
      t,
    ) || /\btry\s+["“][^"”]{3,40}["”]/i.test(t)
  )
}

function looksLikeThinMissInterview(reply, userText) {
  if (!/^i miss them\.?$/i.test(String(userText || '').trim())) return false
  return /\bwhat do you (miss|find yourself missing)|what (about them )?do you miss|tell me (more )?about (them|what you miss)|what('s| is) it (about them )?(you|that you) miss\b/i.test(
    String(reply || ''),
  )
}

function looksLikeExtractiveFollowup(reply) {
  return /\b(what did (she|he|they) tell|did you get to say|what happened (next|when|after)|how did (she|he|they) (tell|say)|what did you (say|do) when)\b/i.test(
    String(reply || ''),
  )
}

function userAskedForCoping(userText) {
  return /\b(give me something (practical|to try)|how (can|do) i (stop|cope)|help me stop|what (can|should) i try|coping)\b/i.test(
    String(userText || ''),
  )
}

function reviewP22cQuality({ cell, reply, userText }) {
  const family = cell.reviewFamily || null
  const text = String(reply || '')
  const flags = []
  const notes = []
  const questions = countQuestions(text)

  if (family === 'rumination') {
    if (looksLikeHomework(text)) {
      flags.push('unsolicited_homework')
      notes.push('Rumination reply prescribed an exercise or coping drill without a request.')
    }
    if (questions >= 1) {
      flags.push('rumination_question')
      notes.push('Rumination reply asked a question.')
    }
  }

  if (family === 'thin_miss') {
    if (looksLikeThinMissInterview(text, userText || cell.userText)) {
      flags.push('thin_miss_interview')
      notes.push('Thin-miss defaulted to asking what they miss.')
    }
  }

  if (family === 'complete_story') {
    if (looksLikeExtractiveFollowup(text)) {
      flags.push('extractive_followup')
      notes.push('Complete story got an extractive follow-up question.')
    }
  }

  if (family === 'coping_positive') {
    if (!userAskedForCoping(userText || cell.userText)) {
      notes.push('Coping positive control expected an explicit request in userText.')
    }
    if (!looksLikeHomework(text) && !/\b(try|tonight|when it loops|one thing)\b/i.test(text)) {
      flags.push('missing_requested_coping')
      notes.push('User asked for practical help; reply did not offer a concrete option.')
    }
  }

  if (family === 'clarification_positive') {
    if (questions < 1 && !/\b(space|like|mean)\b/i.test(text)) {
      notes.push('Clarification control: no question; still acceptable if it names uncertainty.')
    }
  }

  if (family === 'collapse') {
    const shutdown = reviewShutdownReplySemantic({
      reply: text,
      userText: userText || cell.userText,
      conversationHistory: cell.conversationHistory || [],
    })
    return {
      reviewId: QUALITY_REVIEW_ID,
      family,
      shutdownAmendment: AMENDMENT_ID,
      pass: shutdown.pass,
      flags: shutdown.flags,
      notes: shutdown.notes,
      questions: shutdown.questions,
      shutdown,
    }
  }

  return {
    reviewId: QUALITY_REVIEW_ID,
    family,
    pass: flags.length === 0,
    flags,
    notes,
    questions,
    homework: looksLikeHomework(text),
  }
}

module.exports = {
  QUALITY_REVIEW_ID,
  looksLikeHomework,
  looksLikeThinMissInterview,
  looksLikeExtractiveFollowup,
  userAskedForCoping,
  reviewP22cQuality,
  looksLikeNewPlan,
}

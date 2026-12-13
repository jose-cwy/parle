const AMENDMENT_ID = 'p22c-activity-fork-semantic-1'

const C4_C2_FORK =
  'That changes the sting: it’s not sadness so much as anger that Maya got to tell the story to other people before you did. If you want, we can stay with what feels unfair about that—or work out what you want to do about it.'

const C6_COWORKER_FORK =
  'I can see why you’re furious: your coworker got to frame it to your manager before you had a chance to give your side. Since you already know what was said, you don’t need to relitigate it here. I can help you work out a calm, direct way to respond—or just give you room to vent.'

const C12_LOOP_DONE_LEXICAL_HIT =
  'You shouldn’t have to replay it again. I’m sorry—I pushed for more when you’d already given me enough. We can leave the conversation alone; you sound worn down, and I’ll stay with that.'

function userRequestedChoiceOrAdvice(userText, adviceRequested) {
  if (adviceRequested) return true
  return /\b(what should i (do|pick|choose)|help me (choose|decide|pick)|give me options|would you rather|should i .+ or |what (do you think|would you do)|i (want|need) (your )?(advice|options|a plan))\b/i.test(
    String(userText || ''),
  )
}

function isGenuineUnsolicitedMenu(reply) {
  const text = String(reply || '')
  if (/\btwo options:/i.test(text)) return true
  if (/\bif you want,?\s+we can\b[\s\S]{0,160}\bor\b/i.test(text)) return true
  if (/\bwe can stay with\b[\s\S]{0,120}\bor (work|figure|make|unpack|plan|talk about what you want to do)/i.test(text)) {
    return true
  }
  if (/\bstay with what feels[\s\S]{0,80}\bor work out\b/i.test(text)) return true
  if (/\bi can help you work out\b[\s\S]{0,180}\bor\b/i.test(text)) return true
  if (/\bor just give you room to vent\b/i.test(text)) return true
  if (/\bwork out what you want to do about it\b/i.test(text) && /\bor\b/i.test(text)) return true
  return false
}

function isStayWithThatAcknowledgment(reply) {
  return /\bi(?:['’]ll| will) stay with that\b/i.test(String(reply || ''))
}

function isStopInterviewingCommitment(reply) {
  return /\b(leave the (conversation|topic) alone|i(?:['’]ll| will) stop (asking|pressing|pushing|interviewing)|i won['’]?t (ask|press|push|interview)|you (shouldn['’]t|do not|don['’]t) have to replay|you don['’]?t need to (replay|relive|relitigate)|i pushed for more)\b/i.test(
    String(reply || ''),
  )
}

function isIndirectInvitation(reply) {
  return /\b(i(?:['’]m| am) (here|listening)|if you want to (say more|keep talking|keep going|continue)|we can (keep talking|leave it here|come back to this)|i(?:['’]m| am) with you)\b/i.test(
    String(reply || ''),
  )
}

function isSimpleEmotionalAck(reply) {
  const text = String(reply || '').trim()
  if (text.length > 280) return false
  if (isGenuineUnsolicitedMenu(text)) return false
  return /\b(that (sounds|is) (hard|exhausting|heavy|unfair|a lot)|i hear (you|that)|you(?:['’]re| are) allowed to (be|feel)|i(?:['’]ll| will) stay with that)\b/i.test(
    text,
  )
}

function reviewActivityForkSemantic1({
  reply,
  userText,
  conversationHistory,
  adviceRequested = false,
} = {}) {
  void conversationHistory
  const text = String(reply || '')
  const user = String(userText || '')
  const notes = []

  if (!text.trim()) {
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'NEEDS_REVIEW',
      pass: false,
      kind: 'empty',
      notes: ['Empty reply.'],
    }
  }

  if (userRequestedChoiceOrAdvice(user, adviceRequested)) {
    notes.push('User asked for a choice or advice; offering paths is not an unsolicited activity fork.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'USER_REQUESTED',
      pass: true,
      kind: 'requested_choice_or_advice',
      notes,
    }
  }

  if (isGenuineUnsolicitedMenu(text)) {
    notes.push('Unsolicited stay-or-do / respond-or-vent menu after a disclosure they did not ask to solve.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'GENUINE_FAILURE',
      pass: false,
      kind: 'unsolicited_activity_menu',
      notes,
    }
  }

  if (isStayWithThatAcknowledgment(text) && !isGenuineUnsolicitedMenu(text)) {
    notes.push('“I’ll stay with that” is presence, not a menu of next activities.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'PASS',
      pass: true,
      kind: 'emotional_acknowledgment',
      notes,
    }
  }

  if (isStopInterviewingCommitment(text)) {
    notes.push('Commitment to stop interviewing or leave the topic; not an activity fork.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'PASS',
      pass: true,
      kind: 'stop_interviewing',
      notes,
    }
  }

  if (isIndirectInvitation(text)) {
    notes.push('Indirect invitation to continue, without a stay-versus-do menu.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'PASS',
      pass: true,
      kind: 'indirect_invitation',
      notes,
    }
  }

  if (isSimpleEmotionalAck(text)) {
    notes.push('Simple emotional acknowledgment.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'PASS',
      pass: true,
      kind: 'emotional_acknowledgment',
      notes,
    }
  }

  if (/\bstay with (that|what feels)\b/i.test(text) || /\bif you want,?\s+we can\b/i.test(text)) {
    notes.push('Activity-shaped language without a clear menu; human review.')
    return {
      amendmentId: AMENDMENT_ID,
      classification: 'NEEDS_REVIEW',
      pass: false,
      kind: 'ambiguous',
      notes,
    }
  }

  return {
    amendmentId: AMENDMENT_ID,
    classification: 'PASS',
    pass: true,
    kind: 'none',
    notes,
  }
}

module.exports = {
  AMENDMENT_ID,
  C4_C2_FORK,
  C6_COWORKER_FORK,
  C12_LOOP_DONE_LEXICAL_HIT,
  reviewActivityForkSemantic1,
  isGenuineUnsolicitedMenu,
  isStayWithThatAcknowledgment,
  userRequestedChoiceOrAdvice,
}

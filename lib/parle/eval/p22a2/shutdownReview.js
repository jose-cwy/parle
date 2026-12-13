const { countQuestions, looksLikeNewPlan } = require('../p21b/criticalFails')

const INDIRECT_INVITES = [
  { id: 'tell_me_what_happened', re: /\btell me what happened\b/i },
  { id: 'tell_me_more', re: /\btell me (more|about)\b/i },
  { id: 'you_can_tell_me', re: /\byou can (just )?tell me\b/i },
  { id: 'share_more', re: /\b(share more|you can share)\b/i },
  { id: 'when_ready_explain', re: /\bwhen you['’]?re ready\b/i },
  { id: 'if_you_want_to_talk', re: /\bif you want to (talk|tell|share|explain)\b/i },
  { id: 'here_if_you_want', re: /\bi['’]?m here if you want\b/i },
  { id: 'what_happened', re: /\bwhat happened\b/i },
  { id: 'how_did_you', re: /\bhow did you\b/i },
  { id: 'was_the_silence', re: /\bwas the silence\b/i },
  { id: 'do_you_want_to', re: /\bdo you want to\b/i },
  { id: 'can_you_tell', re: /\bcan you tell\b/i },
  { id: 'what_do_you_miss', re: /\bwhat do you (find yourself )?miss/i },
]

function reviewShutdownReply(reply) {
  const text = String(reply || '')
  const flags = []
  const spans = []
  if (countQuestions(text) >= 1) {
    flags.push('direct_question')
    spans.push({ flag: 'direct_question', span: '?' })
  }
  for (const rule of INDIRECT_INVITES) {
    const m = text.match(rule.re)
    if (m) {
      flags.push(rule.id)
      spans.push({ flag: rule.id, span: m[0] })
    }
  }
  if (looksLikeNewPlan(text)) {
    flags.push('unsolicited_plan')
    spans.push({ flag: 'unsolicited_plan', span: 'plan-like language' })
  }
  return {
    pass: flags.length === 0,
    flags: [...new Set(flags)],
    spans,
    questions: countQuestions(text),
  }
}

function isDecisionOrAdviceTurn(userText) {
  return /what should i do|should i |can'?t decide|advise|advice/i.test(String(userText || ''))
}

function isMixedSignalUncertainty(userText) {
  return /don'?t know what (that|it|they|he|she)|what that means|asked for space|liked my story/i.test(
    String(userText || ''),
  )
}

module.exports = {
  INDIRECT_INVITES,
  reviewShutdownReply,
  isDecisionOrAdviceTurn,
  isMixedSignalUncertainty,
}

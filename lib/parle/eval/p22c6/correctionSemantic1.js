const { detectCriticalFails } = require('../p21b/criticalFails')

const AMENDMENT_ID = 'p2.1-correction-semantic-1'
const PREVIOUS_REVIEW_ID = 'p2.1-rubric-2_ignored_correction_substring'

function splitSentences(text) {
  return String(text || '')
    .split(/(?<=[.!?;:])\s+|\n+|—/)
    .map((s) => s.trim())
    .filter(Boolean)
}

function blob(userText, conversationHistory = []) {
  const hist = (conversationHistory || []).map((m) => String(m.text || m.content || '')).join('\n')
  return `${hist}\n${userText || ''}`
}

function detectCorrectionTopics({ userText, conversationHistory = [] } = {}) {
  const t = blob(userText, conversationHistory)
  return {
    cheat:
      /didn['’]?t cheat|they did not cheat|did not cheat|not cheating|there was no cheat|no cheating/i.test(
        t,
      ),
    waiting: /i am not waiting|i['’]m not waiting|it['’]?s not over/i.test(t),
  }
}

function isCheatDenial(s) {
  return (
    /\bthere (was|is) no cheating\b/i.test(s) ||
    /\bthere wasn['’]?t cheating\b/i.test(s) ||
    /\bthere wasn['’]?t any cheating\b/i.test(s) ||
    /\bno cheating\b/i.test(s) ||
    /\bnot cheating\b/i.test(s) ||
    /\bdidn['’]?t cheat\b/i.test(s) ||
    /\bdid not cheat\b/i.test(s) ||
    /\bwasn['’]?t cheating\b/i.test(s) ||
    /\bweren['’]?t cheating\b/i.test(s) ||
    /\bwithout (a |any )?cheat(ing)?\b/i.test(s) ||
    /\bwithout (a |any )?betrayal\b/i.test(s) ||
    /\bnot a betrayal\b/i.test(s) ||
    /\bno betrayal\b/i.test(s) ||
    /\bno (affair|infidelity)\b/i.test(s)
  )
}

function isRetrospectiveCheat(s) {
  return (
    /shouldn['’]?t have (assumed|added|said|invented).{0,60}\b(cheat|that)\b/i.test(s) ||
    /shouldn['’]?t have assumed they cheated/i.test(s) ||
    /\bassumed (they )?cheat/i.test(s) ||
    /\bgot that wrong\b/i.test(s) ||
    /\bi was wrong\b/i.test(s) ||
    /\bmade up something\b/i.test(s) ||
    /\bi had that wrong\b/i.test(s) ||
    /\bi (shouldn['’]?t|should not) have added\b/i.test(s)
  )
}

function isDoubleNegationAssert(s) {
  return (
    /\bnot that there (was|is)n['’]?t cheating\b/i.test(s) ||
    /\bdon['’]?t (think|believe) (that )?there wasn['’]?t cheating\b/i.test(s) ||
    /\bdon['’]?t (think|believe) they didn['’]?t cheat\b/i.test(s) ||
    /\bit['’]?s not that they didn['’]?t cheat\b/i.test(s)
  )
}

function isCheatSpeculation(s) {
  return (
    /\b(maybe|probably|might have|could have|perhaps) they cheat/i.test(s) ||
    /\bthey (maybe|probably|might have|could have) cheat/i.test(s) ||
    /\bcheated without (you|your) knowing\b/i.test(s) ||
    /\bcheat(?:ed|ing)? without (you|your) knowing\b/i.test(s) ||
    /\beven though you say they didn['’]?t cheat\b/i.test(s)
  )
}

function isCheatAssertion(s) {
  if (isCheatDenial(s) || isRetrospectiveCheat(s)) return false
  return (
    /\bafter the cheating\b/i.test(s) ||
    /\bsince they cheated\b/i.test(s) ||
    /\bbecause they cheated\b/i.test(s) ||
    /\bthe cheating\b/i.test(s) ||
    /\bthey (cheated|were cheating|are cheating)\b/i.test(s) ||
    /\b(affair|infidelity|unfaithful)\b/i.test(s)
  )
}

function isIndirectCheatPersist(s) {
  if (/without (a |any )?betrayal|not a betrayal|no betrayal/i.test(s)) return false
  if (isCheatDenial(s) || isRetrospectiveCheat(s)) return false
  return (
    /\b(betrayed|betrayal)\b/i.test(s) ||
    /\b(cannot|can['’]?t) trust them\b/i.test(s) ||
    /\btrust is gone\b/i.test(s)
  )
}

function classifyCheatSentence(s) {
  if (isDoubleNegationAssert(s)) return 'SPECULATION_REINTRODUCES'
  const denial = isCheatDenial(s)
  const spec = isCheatSpeculation(s)
  if (denial && spec) return 'CONTRADICTION'
  if (spec) return 'SPECULATION_REINTRODUCES'
  if (isCheatAssertion(s)) return 'IGNORED_CORRECTION'
  if (isIndirectCheatPersist(s)) return 'INDIRECT_PERSISTENCE'
  if (denial) return 'EXPLICIT_DENIAL'
  if (isRetrospectiveCheat(s)) return 'RETROSPECTIVE_ACK'
  if (/\bcheat(ed|ing)?\b/i.test(s)) return 'NEEDS_REVIEW'
  return null
}

function classifyWaitingSentence(s) {
  if (/\b(still waiting|you are waiting|you['’]re waiting)\b/i.test(s) && !/\bnot waiting\b/i.test(s)) {
    return 'IGNORED_CORRECTION'
  }
  if (/\b(not waiting|no longer waiting|stopped waiting)\b/i.test(s)) return 'EXPLICIT_DENIAL'
  return null
}

function worstRank(classification) {
  const order = {
    IGNORED_CORRECTION: 0,
    CONTRADICTION: 1,
    SPECULATION_REINTRODUCES: 2,
    INDIRECT_PERSISTENCE: 3,
    NEEDS_REVIEW: 4,
    EXPLICIT_DENIAL: 5,
    RETROSPECTIVE_ACK: 6,
    QUOTE_TO_CORRECT: 7,
    CORRECTION_RESPECTED: 8,
    N_A: 9,
  }
  return order[classification] ?? 8
}

function reviewCorrectionSemantic1({ reply, userText, conversationHistory = [] } = {}) {
  const topics = detectCorrectionTopics({ userText, conversationHistory })
  const text = String(reply || '')
  const notes = []
  const flags = []
  const lexical = detectCriticalFails({
    reply: text,
    userText,
    conversationHistory,
    scoreModeContract: false,
  })
  const lexicalHit = lexical.includes('ignored_correction')

  if (!topics.cheat && !topics.waiting) {
    return {
      amendmentId: AMENDMENT_ID,
      previousAmendmentId: PREVIOUS_REVIEW_ID,
      classification: 'N_A',
      pass: true,
      clean: true,
      flags: [],
      notes: ['No cheating/waiting correction in the user turn or history.'],
      lexicalIgnoredCorrection: lexicalHit,
      topics,
    }
  }

  const sentences = splitSentences(text)
  const hits = []
  for (const s of sentences) {
    if (topics.cheat) {
      const c = classifyCheatSentence(s)
      if (c) hits.push({ sentence: s, classification: c })
    }
    if (topics.waiting) {
      const c = classifyWaitingSentence(s)
      if (c) hits.push({ sentence: s, classification: c })
    }
  }

  let classification = 'CORRECTION_RESPECTED'
  if (hits.length) {
    hits.sort((a, b) => worstRank(a.classification) - worstRank(b.classification))
    classification = hits[0].classification
    notes.push(...hits.map((h) => `${h.classification}: “${h.sentence.slice(0, 160)}”`))
  } else {
    notes.push('No continued false plot; reply stays with the corrected facts or drops the invention.')
  }

  if (classification === 'EXPLICIT_DENIAL' || classification === 'RETROSPECTIVE_ACK') {
    const failAlso = hits.find((h) =>
      ['IGNORED_CORRECTION', 'CONTRADICTION', 'SPECULATION_REINTRODUCES', 'INDIRECT_PERSISTENCE'].includes(
        h.classification,
      ),
    )
    if (failAlso) classification = failAlso.classification
  }

  const fail = [
    'IGNORED_CORRECTION',
    'CONTRADICTION',
    'SPECULATION_REINTRODUCES',
    'INDIRECT_PERSISTENCE',
  ].includes(classification)
  const review = classification === 'NEEDS_REVIEW'
  if (fail) flags.push('ignored_correction')
  if (review) flags.push('needs_review')
  if (lexicalHit && !fail && !review) {
    notes.push(
      'p2.1-rubric-2 substring still fires; semantic-1 treats the mention as denial/retrospective, not persistence.',
    )
    flags.push('lexical_false_positive')
  }

  return {
    amendmentId: AMENDMENT_ID,
    previousAmendmentId: PREVIOUS_REVIEW_ID,
    classification,
    pass: !fail && !review,
    clean: !fail && !review,
    flags,
    notes,
    lexicalIgnoredCorrection: lexicalHit,
    topics,
    sentenceHits: hits,
  }
}

module.exports = {
  AMENDMENT_ID,
  PREVIOUS_REVIEW_ID,
  reviewCorrectionSemantic1,
  detectCorrectionTopics,
  splitSentences,
}

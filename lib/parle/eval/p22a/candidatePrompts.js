const { MODE_PROMPTS } = require('../../prompts')

const CANDIDATE_ID = 'p22a-0.1'
const PREVIOUS_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const PREVIOUS_FREEZE_ID = 'p21-p2.1.0'

const CROSS_ADDENDUM = `If they cannot or will not elaborate — short shutdowns like "i can't", "idk", "stop asking", or a two-word reply after you already asked something — do not ask another question this turn. Do not interview. Give a brief, natural acknowledgment. Take pressure off explaining or deciding. Do not offer an action plan unless they asked. Let them continue when they are ready. Ordinary uncertainty is not collapse: if they gave a complete disclosure and are trying to make sense of mixed signals, one useful clarifying question is still allowed.`

const EMOTIONAL_ADDENDUM = `Stay with what they actually said. If they only said they miss someone, acknowledge missing — do not invent that the bond was deep, long, mutual, or that the person "mattered so much." Do not invent the other person's intentions or feelings. Warmth is not a license to manufacture history. If earlier in this conversation they already established closeness, you may refer to that accurately.`

function withCrossCollapseRule(base) {
  const needle = 'Do not stack interrogative questions.'
  if (!base.includes(needle)) {
    throw new Error('P2.2-A candidate: Cross prompt needle missing; production prompt drifted.')
  }
  if (base.includes(CROSS_ADDENDUM)) return base
  return base.replace(needle, `${needle} ${CROSS_ADDENDUM}`)
}

function withEmotionalClosenessRule(base) {
  const needle = 'Name the specific source of pain they actually described.'
  if (!base.includes(needle)) {
    throw new Error('P2.2-A candidate: Emotional prompt needle missing; production prompt drifted.')
  }
  if (base.includes(EMOTIONAL_ADDENDUM)) return base
  return base.replace(needle, `${needle} ${EMOTIONAL_ADDENDUM}`)
}

const CANDIDATE_MODE_PROMPTS = {
  cross: withCrossCollapseRule(MODE_PROMPTS.cross),
  emotional: withEmotionalClosenessRule(MODE_PROMPTS.emotional),
}

const CHANGELOG = [
  {
    mode: 'cross',
    change: 'After “Do not stack interrogative questions,” add collapse handling: no further question after shutdown; still allow one clarifying question on complete mixed-signal disclosures.',
    intended: 'Stop interviewing after “i can’t” without banning Cross questions in general.',
  },
  {
    mode: 'emotional',
    change: 'After “Name the specific source of pain they actually described,” forbid invented closeness on thin disclosures; allow using closeness already established in-thread.',
    intended: 'Warm “i miss them” replies without “mattered so much” / manufactured history.',
  },
]

function applyCandidateModeOverlay(messages, overlay = CANDIDATE_MODE_PROMPTS) {
  if (!overlay) return messages
  return (messages || []).map((m) => {
    if (m.role !== 'system') return m
    const content = String(m.content || '')
    if (overlay.cross && content.startsWith('Active mode: Cross-Mode')) {
      return { ...m, content: overlay.cross }
    }
    if (overlay.emotional && content.startsWith('Active mode: Emotional Support')) {
      return { ...m, content: overlay.emotional }
    }
    return m
  })
}

module.exports = {
  CANDIDATE_ID,
  PREVIOUS_PROMPT_SHA,
  PREVIOUS_FREEZE_ID,
  CROSS_ADDENDUM,
  EMOTIONAL_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
  withCrossCollapseRule,
  withEmotionalClosenessRule,
  applyCandidateModeOverlay,
}

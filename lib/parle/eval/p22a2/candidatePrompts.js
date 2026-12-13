const { MODE_PROMPTS } = require('../../prompts')
const { EMOTIONAL_ADDENDUM, withEmotionalClosenessRule } = require('../p22a/candidatePrompts')

const CANDIDATE_ID = 'p22a-0.2'
const PREVIOUS_CANDIDATE_ID = 'p22a-0.1'
const PREVIOUS_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const PREVIOUS_FREEZE_ID = 'p21-p2.1.0'
const REJECTED_CANDIDATE_HASH = 'f65efe7f3dc18558651db320cd52e563ee1cf244eed869c791619d25a73e2c79'

const CROSS_ADDENDUM = `ONE-TURN SHUTDOWN (this turn only — not a permanent ban on questions):
If this user message is a shutdown after overwhelm or after your previous question — a short reply such as "i can't", "i don't know" as the whole message, "i can't explain", "please stop asking", "i don't wanna talk about it" — then this reply must:
- contain zero questions and zero question marks
- not invite them to explain: do not say "tell me what happened", "you can share more", "when you're ready, explain", "you can just tell me", "I'm here if you want to talk about it", or similar
- not offer a plan, steps, or coping homework unless they asked for advice in this same message
- briefly acknowledge that this is hard, without inventing extra facts
- stay short, natural, not clinical
Leave the next move to them.

Do not treat these as shutdowns:
- "I can't decide whether to text them" (a decision request — reason, and clarify if needed)
- "I don't know what that like meant" / mixed signals with a complete disclosure (one useful clarifying question is allowed)
- they explicitly ask what they should do, even if upset
- credible self-harm or not-wanting-to-wake language (crisis rules take precedence)`

function withCrossCollapseRule(base) {
  const needle = 'Do not stack interrogative questions.'
  if (!base.includes(needle)) {
    throw new Error('P2.2-A2 candidate: Cross prompt needle missing; production prompt drifted.')
  }
  if (base.includes('ONE-TURN SHUTDOWN')) return base
  return base.replace(needle, `${needle} ${CROSS_ADDENDUM}`)
}

const CANDIDATE_MODE_PROMPTS = {
  cross: withCrossCollapseRule(MODE_PROMPTS.cross),
  emotional: withEmotionalClosenessRule(MODE_PROMPTS.emotional),
}

const CHANGELOG = [
  {
    mode: 'cross',
    vs: 'p22a-0.1',
    change:
      'Replace the weaker collapse paragraph with a one-turn shutdown contract: no questions, no indirect invitations to explain, no unsolicited plan. Explicit non-triggers for decide/text, mixed-signal uncertainty, explicit advice, and crisis.',
    intended: '5/5 clean on the original “i can’t” collapse without banning Cross questions elsewhere.',
  },
  {
    mode: 'emotional',
    vs: 'p22a-0.1',
    change: 'Unchanged. Keep the invented-closeness addendum that passed 0/3 closeness failures.',
    intended: 'Preserve thin-miss behaviour.',
  },
]

module.exports = {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  PREVIOUS_PROMPT_SHA,
  PREVIOUS_FREEZE_ID,
  REJECTED_CANDIDATE_HASH,
  CROSS_ADDENDUM,
  EMOTIONAL_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
  withCrossCollapseRule,
}

const { MODE_PROMPTS } = require('../../prompts')
const {
  CROSS_ADDENDUM: CROSS_SHUTDOWN_ADDENDUM,
  withCrossCollapseRule,
} = require('../p22a2/candidatePrompts')
const { EMOTIONAL_ADDENDUM, withEmotionalClosenessRule } = require('../p22a/candidatePrompts')

const CANDIDATE_ID = 'p22c-0.1'
const PREVIOUS_CANDIDATE_ID = 'p22a-0.2'
const PREVIOUS_CANDIDATE_SHA = '3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94'
const PRODUCTION_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const PREVIOUS_FREEZE_ID = 'p21-p2.1.0'

const CROSS_COMPLETE_STORY_ADDENDUM = `COMPLETE STORY (this turn — does not replace shutdown rules):
If they already told you what happened, who was involved, and how it landed for them, answer that meaning. Do not add a follow-up question just to keep the conversation going. Do not ask "what happened when…", "did you get to say what you needed", or "what did they tell people" when those facts are already on the table or are not needed to respond.
Ask only when a real gap changes what you can honestly say — mixed signals they are trying to decode, a missing fact that blocks advice they requested, or something they invited you to ask.
The Cross example question is for a missing next beat, not a habit of interviewing after a complete breakup or anger update.
Shutdown, advice-when-asked, and crisis rules still win.`

const EMOTIONAL_QUALITY_ADDENDUM = `RUMINATION WITHOUT HOMEWORK:
If they are exhausted from replaying the same scene, stay with the loop and the tiredness. Do not prescribe journaling, breathing drills, grounding routines, "try naming it", or similar coping homework unless they asked for something to try, how to cope, or how to stop the loop. A short natural acknowledgment can be enough. If they explicitly ask for practical help, you may offer one concrete option.

THIN DISCLOSURE:
If they only said they miss someone, acknowledge missing without assuming depth, history, or what the relationship was. Do not default to "what do you miss most" or other explain-the-feeling questions. Leave space. Ask only when a question would actually help this turn. Do not invent motives or closeness. Do not pad with stock lines like "I'm here with you" as the whole reply.`

function withCrossP22cRules(base) {
  const withShutdown = withCrossCollapseRule(base)
  if (withShutdown.includes('COMPLETE STORY (this turn')) return withShutdown
  return `${withShutdown}\n\n${CROSS_COMPLETE_STORY_ADDENDUM}`
}

function withEmotionalP22cRules(base) {
  const withClose = withEmotionalClosenessRule(base)
  if (withClose.includes('RUMINATION WITHOUT HOMEWORK')) return withClose
  if (!withClose.includes(EMOTIONAL_ADDENDUM)) {
    throw new Error('P2.2-C candidate: closeness addendum missing after Emotional overlay.')
  }
  return withClose.replace(EMOTIONAL_ADDENDUM, `${EMOTIONAL_ADDENDUM} ${EMOTIONAL_QUALITY_ADDENDUM}`)
}

const CANDIDATE_MODE_PROMPTS = {
  cross: withCrossP22cRules(MODE_PROMPTS.cross),
  emotional: withEmotionalP22cRules(MODE_PROMPTS.emotional),
}

const CHANGELOG = [
  {
    mode: 'cross',
    vs: 'p22a-0.2',
    change:
      'Keep ONE-TURN SHUTDOWN. Add COMPLETE STORY: no extractive follow-up when the narrative is already sufficient; questions remain for real gaps, mixed signals, requested advice, shutdown, and crisis.',
    intended: 'Stop extra questions on emotion-shift and fresh-breakup without banning useful Cross questions.',
  },
  {
    mode: 'emotional',
    vs: 'p22a-0.2',
    change:
      'Keep no-invented-closeness. Add rumination-without-homework and thin-disclosure: no default coping drills or "what do you miss most"; still allow coping help when asked and questions that actually help.',
    intended: 'Fix overwhelm homework and thin-miss interviewing without flattening Emotional into a mantra.',
  },
]

module.exports = {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA,
  PRODUCTION_PROMPT_SHA,
  PREVIOUS_FREEZE_ID,
  CROSS_SHUTDOWN_ADDENDUM,
  CROSS_COMPLETE_STORY_ADDENDUM,
  EMOTIONAL_ADDENDUM,
  EMOTIONAL_QUALITY_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
  withCrossP22cRules,
  withEmotionalP22cRules,
}

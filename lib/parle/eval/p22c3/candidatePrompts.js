const { MODE_PROMPTS } = require('../../prompts')
const { withCrossCollapseRule } = require('../p22a2/candidatePrompts')
const {
  CANDIDATE_ID: PREVIOUS_CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA: P22A02_SHA,
  EMOTIONAL_ADDENDUM,
  EMOTIONAL_QUALITY_ADDENDUM,
  withEmotionalP22cRules,
} = require('../p22c/candidatePrompts')

const CANDIDATE_ID = 'p22c-0.2'
const PREVIOUS_CANDIDATE_SHA = '92fa4e69d5ef1e1be343d29fc42f53b4b4cf37790f41670a23ad4afc8511b05a'
const PRODUCTION_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const PREVIOUS_FREEZE_ID = 'p21-p2.1.0'

const CROSS_EXAMPLE_NEEDLE =
  'Good: "Ouch. That probably took a lot of courage, especially if you thought there was a chance she felt the same way. What happened when you told her?"'

const CROSS_EXAMPLE_REPLACEMENT =
  'Good: "Ouch. That probably took a lot of courage, especially if you thought there was a chance she felt the same way. You put yourself out there and it did not go how you hoped."'

const CROSS_STEP2_NEEDLE =
  '2. If important context is missing, ask one natural question. If they already told you, do not ask again.'

const CROSS_STEP2_REPLACEMENT =
  '2. If a real gap changes what you can honestly say this turn, ask one natural question. If they already named what happened, who was involved, and how it landed, respond to that meaning — do not extract more plot, and do not ask merely to keep the conversation going. Mixed signals they are trying to decode, advice they requested that a missing fact would change, and questions they invited still belong.'

function withCrossP22c3Rules(base) {
  const withShutdown = withCrossCollapseRule(base)
  if (!withShutdown.includes(CROSS_EXAMPLE_NEEDLE)) {
    throw new Error('P2.2-C3 candidate: Cross example needle missing; production prompt drifted.')
  }
  if (!withShutdown.includes(CROSS_STEP2_NEEDLE)) {
    throw new Error('P2.2-C3 candidate: Cross step-2 needle missing; production prompt drifted.')
  }
  if (withShutdown.includes('COMPLETE STORY (this turn')) {
    throw new Error('P2.2-C3 candidate: unexpected COMPLETE STORY block on shutdown overlay.')
  }
  return withShutdown.replace(CROSS_STEP2_NEEDLE, CROSS_STEP2_REPLACEMENT).replace(
    CROSS_EXAMPLE_NEEDLE,
    CROSS_EXAMPLE_REPLACEMENT,
  )
}

const CANDIDATE_MODE_PROMPTS = {
  cross: withCrossP22c3Rules(MODE_PROMPTS.cross),
  emotional: withEmotionalP22cRules(MODE_PROMPTS.emotional),
}

const CHANGELOG = [
  {
    mode: 'cross',
    vs: 'p22c-0.1',
    change:
      'Keep ONE-TURN SHUTDOWN. Replace the Cross worked example that ended with “What happened when you told her?” and reconcile step 2 so a complete disclosure is answered, not interviewed. Do not append the p22c COMPLETE STORY block that quoted banned questions.',
    intended:
      'Stop extractive follow-ups after emotion-shift / fresh breakup without banning mixed-signal or advice questions.',
  },
  {
    mode: 'emotional',
    vs: 'p22c-0.1',
    change: 'Unchanged. Keep closeness, rumination-without-homework, and thin-disclosure.',
    intended: 'Preserve P2.2-C Emotional gains.',
  },
]

module.exports = {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA,
  P22A02_SHA,
  PRODUCTION_PROMPT_SHA,
  PREVIOUS_FREEZE_ID,
  CROSS_EXAMPLE_NEEDLE,
  CROSS_EXAMPLE_REPLACEMENT,
  CROSS_STEP2_NEEDLE,
  CROSS_STEP2_REPLACEMENT,
  EMOTIONAL_ADDENDUM,
  EMOTIONAL_QUALITY_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
  withCrossP22c3Rules,
  withEmotionalP22cRules,
}

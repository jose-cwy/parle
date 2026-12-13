const { sha256Text } = require('../hash')
const {
  CANDIDATE_MODE_PROMPTS: PARENT_OVERLAY,
  candidateHash: parentHash,
  CROSS_TOLD_AROUND_ADDENDUM,
} = require('../p22c12/candidatePrompts')
const { EARLY_NEUTRAL, SUFFICIENCY_ADDENDUM } = require('../p22c4/experiments')

const CANDIDATE_ID = 'p22c-0.5'
const PARENT_ID = 'p22c-0.4'
const EXPECTED_PARENT_SHA = '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63'

const EMOTIONAL_TOLD_AROUND_ADDENDUM = `WHEN THE STORY WAS TOLD AROUND THEM (this turn):
If they already said someone else announced, posted, forwarded, or told people something without them, stay with the exposure, exclusion, or loss of control they named. Warm naming of how that landed is enough. You do not need unused details of what was said to others. Do not ask what that person told them, who heard which version, or whether the content was private, unless they invited that. Closeness, rumination-without-homework, and thin-disclosure rules still stand.`

function withEmotionalToldAround(emotional) {
  if (emotional.includes('WHEN THE STORY WAS TOLD AROUND THEM')) return emotional
  return `${emotional}\n\n${EMOTIONAL_TOLD_AROUND_ADDENDUM}`
}

const CANDIDATE_MODE_PROMPTS = {
  cross: PARENT_OVERLAY.cross,
  emotional: withEmotionalToldAround(PARENT_OVERLAY.emotional),
}

function candidateHash() {
  return sha256Text(
    [CANDIDATE_ID, CANDIDATE_MODE_PROMPTS.cross, CANDIDATE_MODE_PROMPTS.emotional, EARLY_NEUTRAL, SUFFICIENCY_ADDENDUM].join(
      '\n',
    ),
  )
}

function assertParentFrozen() {
  const sha = parentHash()
  if (sha !== EXPECTED_PARENT_SHA) {
    const err = new Error(`p22c-0.4 parent drifted: ${sha}`)
    err.code = 'P22D2_PARENT_DRIFT'
    throw err
  }
  return sha
}

const CHANGELOG = [
  {
    mode: 'emotional',
    vs: 'p22c-0.4',
    change:
      'One addendum: when someone else already announced, posted, forwarded, or told people something without them, stay with exposure/exclusion/loss of control; do not ask unused content of that disclosure. Keeps closeness, rumination-without-homework, and thin-disclosure.',
    intended: 'Close the genuine Emotional extractive follow-up after told-around disclosures without copying Cross BASE or Cross overlay.',
  },
  {
    mode: 'cross',
    vs: 'p22c-0.4',
    change: 'Unchanged (byte-equal overlay).',
    intended: 'Keep Cross isolation.',
  },
]

module.exports = {
  CANDIDATE_ID,
  PARENT_ID,
  EXPECTED_PARENT_SHA,
  EMOTIONAL_TOLD_AROUND_ADDENDUM,
  CROSS_TOLD_AROUND_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  candidateHash,
  assertParentFrozen,
  CHANGELOG,
  parentHash,
}

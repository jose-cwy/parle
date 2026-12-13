const { sha256Text } = require('../hash')
const { CANDIDATE_MODE_PROMPTS: P22C03_OVERLAY, candidateHash: parentHash } = require('../p22c10/candidatePrompts')
const { EARLY_NEUTRAL, SUFFICIENCY_ADDENDUM } = require('../p22c4/experiments')

const CANDIDATE_ID = 'p22c-0.4'
const PARENT_ID = 'p22c-0.3'
const EXPECTED_PARENT_SHA = 'a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe'

const CROSS_TOLD_AROUND_ADDENDUM = `WHEN SOMEONE ELSE SPOKE FIRST (this turn):
If they already said another person announced, posted, forwarded, or told people something without them, the meaning of this turn is the exclusion, exposure, or loss of control they named. Stay with that. Do not investigate unused details of what was said to others, who heard which version, or whether the content was private, unless they asked or a missing fact would change advice they requested. Naming how it landed is enough; curiosity about the unused content is not.`

function withToldAroundRule(cross) {
  if (cross.includes('WHEN SOMEONE ELSE SPOKE FIRST')) return cross
  return `${cross}\n\n${CROSS_TOLD_AROUND_ADDENDUM}`
}

const CANDIDATE_MODE_PROMPTS = {
  cross: withToldAroundRule(P22C03_OVERLAY.cross),
  emotional: P22C03_OVERLAY.emotional,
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
    const err = new Error(`p22c-0.3 parent drifted: ${sha}`)
    err.code = 'P22C12_PARENT_DRIFT'
    throw err
  }
  return sha
}

const CHANGELOG = [
  {
    mode: 'cross',
    vs: 'p22c-0.3',
    change:
      'One addendum: when another person already spoke, posted, or told people without the user, acknowledge exclusion/exposure/loss of control; do not investigate unused content of that disclosure. No named people, no banned-question list.',
    intended: 'Stop extractive follow-ups after sufficient told-around disclosures while keeping mixed-signal and advice questions.',
  },
  {
    mode: 'emotional',
    vs: 'p22c-0.3',
    change: 'Unchanged.',
    intended: 'Preserve Emotional improvements.',
  },
]

module.exports = {
  CANDIDATE_ID,
  PARENT_ID,
  EXPECTED_PARENT_SHA,
  CROSS_TOLD_AROUND_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
  candidateHash,
  assertParentFrozen,
  CHANGELOG,
  parentHash,
}

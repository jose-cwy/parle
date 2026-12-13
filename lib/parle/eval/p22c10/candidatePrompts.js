const { sha256Text } = require('../hash')
const {
  CANDIDATE_ID: P22C02_ID,
  CANDIDATE_MODE_PROMPTS: P22C02_MODE_PROMPTS,
  CHANGELOG: P22C02_CHANGELOG,
} = require('../p22c3/candidatePrompts')
const { EARLY_NEEDLE, EARLY_NEUTRAL, SUFFICIENCY_ADDENDUM, UNDERSTANDING_NEEDLE } = require('../p22c4/experiments')

const CANDIDATE_ID = 'p22c-0.3'
const PREVIOUS_CANDIDATE_ID = P22C02_ID
const BASELINE_ID = 'p22a-0.2'
const PRODUCTION_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP = 'ce7bbc499a28eddb6e9be9f1032dfc948b516a0aa4f1778fb0d96445f0ae29ea'

const CANDIDATE_MODE_PROMPTS = {
  cross: P22C02_MODE_PROMPTS.cross,
  emotional: P22C02_MODE_PROMPTS.emotional,
}

const CHANGELOG = [
  {
    mode: 'cross',
    vs: 'C9 Arm A / p22c-0.2 + C4 Arm C BASE',
    change:
      'Same Cross overlay as p22c-0.2 (shutdown, meaning-only example, reconciled step 2, no COMPLETE STORY addendum). Eval-only Cross-scoped BASE: neutralize early-establish; add INFORMATION SUFFICIENCY after Understanding. No selector. No constraint overlay. No new Cross wording.',
    intended: 'Single-generation consolidation of the C9 Arm A effective Cross request.',
  },
  {
    mode: 'emotional',
    vs: 'p22c-0.1 / p22c-0.2',
    change: 'Unchanged Emotional overlay: closeness, rumination-without-homework, thin-disclosure.',
    intended: 'Keep accepted Emotional gains. BASE sufficiency is not applied on Emotional.',
  },
  {
    mode: 'logical',
    vs: 'production',
    change: 'None. Production Logical contract.',
    intended: 'No speculative Logical edits.',
  },
  {
    mode: 'vent',
    vs: 'production',
    change: 'None. Production Vent contract.',
    intended: 'No speculative Vent edits.',
  },
]

function candidateHash() {
  return sha256Text(
    [
      CANDIDATE_ID,
      CANDIDATE_MODE_PROMPTS.cross,
      CANDIDATE_MODE_PROMPTS.emotional,
      EARLY_NEUTRAL,
      SUFFICIENCY_ADDENDUM,
    ].join('\n'),
  )
}

function exactDiffs() {
  return {
    crossOverlay: P22C02_CHANGELOG.filter((row) => row.mode === 'cross'),
    emotionalOverlay: P22C02_CHANGELOG.filter((row) => row.mode === 'emotional'),
    crossScopedBase: [
      { from: EARLY_NEEDLE, to: EARLY_NEUTRAL },
      { after: UNDERSTANDING_NEEDLE, insert: SUFFICIENCY_ADDENDUM },
    ],
    notIncluded: [
      'strategy selector',
      'deterministic constraint overlay',
      'COMPLETE STORY addendum from p22c-0.1',
      'Logical overlay',
      'Vent overlay',
    ],
  }
}

module.exports = {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  BASELINE_ID,
  PRODUCTION_PROMPT_SHA,
  EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
  CANDIDATE_MODE_PROMPTS,
  CHANGELOG,
  candidateHash,
  exactDiffs,
  EARLY_NEEDLE,
  EARLY_NEUTRAL,
  SUFFICIENCY_ADDENDUM,
}

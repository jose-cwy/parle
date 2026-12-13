const { hashJson } = require('../hash')
const { canonicalHoldouts, HOLDOUT_ID } = require('./holdouts')
const { candidateHash, EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP } = require('./candidatePrompts')
const { EXPECTED_P22C7_DATASET_SHA } = require('../p22c7/freeze')
const { EXPECTED_C8_SELECTOR_FREEZE } = require('../p22c9/freeze')
const { EXPECTED_P22C9_DATASET_SHA } = require('../p22c9/freeze')

const EXPECTED_P22C10_HOLDOUT_SHA = 'b1512a0f5a472e7a08b305073e0e990bf3842d6856f36378ffc258a0bc197272'
const EXPECTED_P22C03_CANDIDATE_SHA = 'a3c7dcd8812fdb1306a31bb9a6fbaa2482a114353d1985b429942ad120ccdbfe'

function holdoutSha() {
  return hashJson(canonicalHoldouts())
}

function assertHoldoutFrozen() {
  const sha = holdoutSha()
  if (sha !== EXPECTED_P22C10_HOLDOUT_SHA) {
    const err = new Error(`C10 holdout drifted: ${sha} !== ${EXPECTED_P22C10_HOLDOUT_SHA}`)
    err.code = 'P22C10_HOLDOUT_DRIFT'
    throw err
  }
  return sha
}

function assertCandidateFrozen() {
  const sha = candidateHash()
  if (sha !== EXPECTED_P22C03_CANDIDATE_SHA) {
    const err = new Error(`C10 candidate drifted: ${sha} !== ${EXPECTED_P22C03_CANDIDATE_SHA}`)
    err.code = 'P22C10_CANDIDATE_DRIFT'
    throw err
  }
  return sha
}

module.exports = {
  HOLDOUT_ID,
  holdoutSha,
  candidateHash,
  assertHoldoutFrozen,
  assertCandidateFrozen,
  EXPECTED_P22C10_HOLDOUT_SHA,
  EXPECTED_P22C03_CANDIDATE_SHA,
  EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
  EXPECTED_P22C7_DATASET_SHA,
  EXPECTED_C8_SELECTOR_FREEZE,
  EXPECTED_P22C9_DATASET_SHA,
}

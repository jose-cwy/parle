const { hashJson } = require('../hash')
const { canonicalHoldout, DATASET_ID } = require('./dataset')
const { candidateHash, assertParentFrozen, EXPECTED_PARENT_SHA } = require('./candidatePrompts')
const { EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP } = require('../p22c10/candidatePrompts')

const EXPECTED_P22C12_HOLDOUT_SHA = '7c84c3848897963a67faaef18dc295da66defeed73b3e2fcf8290e8646aafa97'
const EXPECTED_P22C04_CANDIDATE_SHA = '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63'

function holdoutSha() {
  return hashJson(canonicalHoldout())
}

function assertHoldoutFrozen() {
  const sha = holdoutSha()
  if (sha !== EXPECTED_P22C12_HOLDOUT_SHA) {
    const err = new Error(`C12 holdout drifted: ${sha}`)
    err.code = 'P22C12_HOLDOUT_DRIFT'
    throw err
  }
  return sha
}

module.exports = {
  DATASET_ID,
  holdoutSha,
  assertHoldoutFrozen,
  assertParentFrozen,
  candidateHash,
  EXPECTED_P22C12_HOLDOUT_SHA,
  EXPECTED_P22C04_CANDIDATE_SHA,
  EXPECTED_PARENT_SHA,
  EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
}

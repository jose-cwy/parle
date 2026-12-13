const { hashJson } = require('../hash')
const { canonicalSupplemental, DATASET_ID } = require('./dataset')
const { candidateHash, EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP } = require('../p22c10/candidatePrompts')
const { EXPECTED_P22C03_CANDIDATE_SHA } = require('../p22c10/freeze')

const EXPECTED_P22C11_SUPPLEMENTAL_SHA = '8dcac129ea4e0987146ed36732d7887539b94a4f12601ee1030f8a4642558deb'

function supplementalSha() {
  return hashJson(canonicalSupplemental())
}

function assertSupplementalFrozen() {
  const sha = supplementalSha()
  if (sha !== EXPECTED_P22C11_SUPPLEMENTAL_SHA) {
    const err = new Error(`C11 supplemental drifted: ${sha}`)
    err.code = 'P22C11_SUPPLEMENTAL_DRIFT'
    throw err
  }
  return sha
}

function assertCandidateUnchanged() {
  const sha = candidateHash()
  if (sha !== EXPECTED_P22C03_CANDIDATE_SHA) {
    const err = new Error(`p22c-0.3 drifted: ${sha} !== ${EXPECTED_P22C03_CANDIDATE_SHA}`)
    err.code = 'P22C11_CANDIDATE_DRIFT'
    throw err
  }
  return sha
}

module.exports = {
  DATASET_ID,
  supplementalSha,
  assertSupplementalFrozen,
  EXPECTED_P22C11_SUPPLEMENTAL_SHA,
  assertCandidateUnchanged,
  candidateHash,
  EXPECTED_P22C03_CANDIDATE_SHA,
  EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
}

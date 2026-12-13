const { hashJson } = require('../hash')
const { canonicalFresh, DATASET_ID } = require('./dataset')
const { candidateHash, assertParentFrozen, EXPECTED_PARENT_SHA } = require('./candidatePrompts')

const EXPECTED_P22D2_HOLDOUT_SHA = '87dc8e6ac96eb6977a6c99b1b7430b861e0725a1d53fd9952d8c7b451f86ebd6'
const EXPECTED_PARENT_CANDIDATE_SHA = '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63'
const EXPECTED_CANDIDATE_SHA = 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2'

function holdoutSha() {
  return hashJson(canonicalFresh())
}

function assertHoldoutFrozen() {
  const sha = holdoutSha()
  if (sha !== EXPECTED_P22D2_HOLDOUT_SHA) {
    const err = new Error(`P2.2-D2 holdout drifted: ${sha}`)
    err.code = 'P22D2_HOLDOUT_DRIFT'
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
  EXPECTED_P22D2_HOLDOUT_SHA,
  EXPECTED_PARENT_CANDIDATE_SHA,
  EXPECTED_CANDIDATE_SHA,
  EXPECTED_PARENT_SHA,
}

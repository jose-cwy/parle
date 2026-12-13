const { hashJson } = require('../hash')
const { canonicalDataset, DATASET_ID } = require('./dataset')
const { selectorFreezeFingerprint } = require('../p22c8/selectorSpec')
const { EXPECTED_P22C7_DATASET_SHA } = require('../p22c7/freeze')

const EXPECTED_C8_SELECTOR_FREEZE = 'f660623d895c53f885cddf8d63bc16ca5a2685f947e2ea4c72201ce312a627a8'
const EXPECTED_P22C9_DATASET_SHA = 'a56ad830d9785af5c00bbb0781f223a5eb375bb4d4d649a67c5ec49111d63d7b'

function datasetSha() {
  return hashJson(canonicalDataset())
}

function assertDatasetFrozen() {
  const sha = datasetSha()
  if (sha !== EXPECTED_P22C9_DATASET_SHA) {
    const err = new Error(`C9 dataset drifted: ${sha} !== ${EXPECTED_P22C9_DATASET_SHA}`)
    err.code = 'P22C9_DATASET_DRIFT'
    throw err
  }
  return sha
}

function assertC8SelectorFrozen() {
  const sha = selectorFreezeFingerprint()
  if (sha !== EXPECTED_C8_SELECTOR_FREEZE) {
    const err = new Error(`C8 selector freeze drifted: ${sha} !== ${EXPECTED_C8_SELECTOR_FREEZE}`)
    err.code = 'P22C9_SELECTOR_DRIFT'
    throw err
  }
  return sha
}

module.exports = {
  DATASET_ID,
  datasetSha,
  assertDatasetFrozen,
  assertC8SelectorFrozen,
  EXPECTED_C8_SELECTOR_FREEZE,
  EXPECTED_P22C9_DATASET_SHA,
  EXPECTED_P22C7_DATASET_SHA,
}

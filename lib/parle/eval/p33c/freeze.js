const { hashJson } = require('../hash')
const { freezePayload } = require('./dataset')

const P33C_EXTRACT_DATASET_SHA = '430d3a40b17ce790ab16e3a7e669f925cef28e2663d39f3ec494ba550f2c5cf1'
const PARENT_EXTRACT_PROMPT_SHA = '0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a'
const CANDIDATE_ID = 'p33c-extract-0.1'
const CANDIDATE_EXTRACT_SHA = 'fd03a0012058312dbf8a5190566dba5ce0009e25c56f9b61b482bb07f769a07d'
const HISTORICAL_PRODUCTION_COMBINED = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const P33C_MAX_LIVE_CALLS = 50
const P33C_MAX_LIVE_USD = 5

function datasetShaNow() {
  return hashJson(freezePayload())
}

function assertDatasetFrozen() {
  const now = datasetShaNow()
  if (now !== P33C_EXTRACT_DATASET_SHA) {
    const error = new Error(`P33C dataset drifted: ${now} !== ${P33C_EXTRACT_DATASET_SHA}`)
    error.code = 'P33C_DATASET_DRIFT'
    throw error
  }
  return now
}

module.exports = {
  P33C_EXTRACT_DATASET_SHA,
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_SHA,
  HISTORICAL_PRODUCTION_COMBINED,
  P33C_MAX_LIVE_CALLS,
  P33C_MAX_LIVE_USD,
  datasetShaNow,
  assertDatasetFrozen,
}

const fs = require('fs')
const path = require('path')
const { hashJson, sha256File, sha256Text } = require('../hash')
const { freezePayload, usefulDenominator, CASES, REPEAT_IDS, SUMMARIES, THRESHOLDS } = require('./dataset')
const { candidateExtractSha } = require('../p33g/candidateExtract')

const PARENT_EXTRACT_PROMPT_SHA = '0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a'
const CANDIDATE_ID = 'p33g-extract-0.1'
const CANDIDATE_EXTRACT_SHA = '58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d'
const DEVELOPMENT_ID = 'p22c-0.5'
const DEVELOPMENT_SHA = 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2'
const P33F_INTEGRITY_MANIFEST_ID = 'p33f-integrity-1'
const P33F_MEMORY_PROCESSING = '3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622'
const INTEGRITY_MANIFEST_ID = 'p33g3-integrity-1'
const HISTORICAL_PRODUCTION_COMBINED = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'
const P33G_HISTORICAL_VERDICT = 'FAIL'

const P33G3_DATASET_SHA = '8caf90ea2fc779dc5e3a2fe6cee3966b102d82ccd946ed04b719cd8ed02da815'
const P33G3_COMPILER_SHA = 'ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545'

const PLANNED_EXTRACT_CALLS = 55
const PLANNED_SUMMARY_CALLS = 8
const PLANNED_CALLS = 63
const P33G3_MAX_LIVE_CALLS = 70
const P33G3_MAX_LIVE_USD = 5

function compilerPath() {
  return path.join(__dirname, 'conservativeCompiler.js')
}

function datasetShaNow() {
  return hashJson(freezePayload())
}

function compilerShaNow() {
  return sha256File(compilerPath())
}

function assertDatasetFrozen() {
  const evalSha = datasetShaNow()
  if (evalSha !== P33G3_DATASET_SHA) {
    const error = new Error(`P33G3 dataset drifted: ${evalSha}`)
    error.code = 'P33G3_DATASET_DRIFT'
    throw error
  }
  if (CASES.length !== 25) throw new Error('fresh case count drifted')
  if (REPEAT_IDS.length !== 5) throw new Error('repeat count drifted')
  if (SUMMARIES.length !== 8) throw new Error('summary count drifted')
  if (THRESHOLDS.armBAccept !== 23) throw new Error('acceptance threshold drifted')
  if (THRESHOLDS.usefulRetention !== 0.85) throw new Error('useful threshold drifted')
  if (usefulDenominator() < 1) throw new Error('useful denominator empty')
  return { evalSha, usefulDenominator: usefulDenominator() }
}

function assertCompilerFrozen() {
  const sha = compilerShaNow()
  if (sha !== P33G3_COMPILER_SHA) {
    const error = new Error(`P33G3 compiler drifted: ${sha}`)
    error.code = 'P33G3_COMPILER_DRIFT'
    throw error
  }
  return sha
}

function assertCandidateFrozen() {
  if (candidateExtractSha() !== CANDIDATE_EXTRACT_SHA) {
    throw new Error('p33g-extract-0.1 drifted')
  }
  return CANDIDATE_EXTRACT_SHA
}

module.exports = {
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_SHA,
  DEVELOPMENT_ID,
  DEVELOPMENT_SHA,
  P33F_INTEGRITY_MANIFEST_ID,
  P33F_MEMORY_PROCESSING,
  INTEGRITY_MANIFEST_ID,
  HISTORICAL_PRODUCTION_COMBINED,
  P33G_HISTORICAL_VERDICT,
  P33G3_DATASET_SHA,
  P33G3_COMPILER_SHA,
  PLANNED_EXTRACT_CALLS,
  PLANNED_SUMMARY_CALLS,
  PLANNED_CALLS,
  P33G3_MAX_LIVE_CALLS,
  P33G3_MAX_LIVE_USD,
  datasetShaNow,
  compilerShaNow,
  assertDatasetFrozen,
  assertCompilerFrozen,
  assertCandidateFrozen,
  sha256Text,
}

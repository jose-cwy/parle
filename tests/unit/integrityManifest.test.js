const test = require('node:test')
const assert = require('node:assert/strict')
const {
  HISTORICAL_PRODUCTION_COMBINED,
  CONVERSATIONAL_FILES,
  MEMORY_PROCESSING_FILES,
  SAFETY_FILES,
  EXPECTED_CONVERSATIONAL_COMBINED,
  EXPECTED_EXTRACT_PROMPT_SHA,
  EXPECTED_DEVELOPMENT_SHA,
  EXPECTED_MEMORY_PROCESSING_COMBINED,
  PREVIOUS_MEMORY_PROCESSING_COMBINED,
  P33E_INTEGRITY_MANIFEST_ID,
  P33F_INTEGRITY_MANIFEST_ID,
  P33E_MEMORY_PROCESSING_COMBINED,
  P33F_MEMORY_PROCESSING_COMBINED,
  P33G3_INTEGRITY_MANIFEST_ID,
  P33G3_MEMORY_PROCESSING_COMBINED,
  P33H_INTEGRITY_MANIFEST_ID,
  P33H_MEMORY_PROCESSING_COMBINED,
  EXPECTED_SAFETY_COMBINED,
  PREVIOUS_INTEGRITY_MANIFEST_ID,
  INTEGRITY_MANIFEST_ID,
  EXPECTED_SESSION_SUMMARY_PROMPT_SHA,
  REJECTED_INCOMPLETE_MEMORY_PROCESSING_COMBINED,
  computeIntegrity,
  assertHistoricalCombinedUnchanged,
  assertConversationalIntegrity,
  assertExtractPromptIntegrity,
  assertDevelopmentOverlayIntegrity,
  assertActivatedIntegrity,
  combineWithOverride,
  extractPromptShaNow,
} = require('../../lib/parle/eval/integrityManifest')
const { hashPromptFiles } = require('../../lib/parle/eval/hash')
const { PRODUCTION_PROMPT_SHA } = require('../../lib/parle/devPrompt')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { CANDIDATE_EXTRACT_PROMPT } = require('../../lib/parle/eval/p33c/candidateExtract')

test('historical production combined constant is not overwritten', () => {
  assert.equal(HISTORICAL_PRODUCTION_COMBINED, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  assert.equal(PRODUCTION_PROMPT_SHA, HISTORICAL_PRODUCTION_COMBINED)
  assert.equal(assertHistoricalCombinedUnchanged(), HISTORICAL_PRODUCTION_COMBINED)
  const mixedNow = hashPromptFiles().combined
  assert.notEqual(mixedNow, HISTORICAL_PRODUCTION_COMBINED)
})

test('conversational, extract, overlay, and safety surfaces have identities', () => {
  const snap = computeIntegrity()
  assert.equal(assertConversationalIntegrity(), EXPECTED_CONVERSATIONAL_COMBINED)
  assert.equal(snap.conversational, EXPECTED_CONVERSATIONAL_COMBINED)
  assert.equal(assertExtractPromptIntegrity(), EXPECTED_EXTRACT_PROMPT_SHA)
  assert.equal(extractPromptShaNow(), EXPECTED_EXTRACT_PROMPT_SHA)
  assert.equal(assertDevelopmentOverlayIntegrity(), EXPECTED_DEVELOPMENT_SHA)
  assert.equal(snap.developmentOverlayId, 'p22c-0.5')
  assert.match(snap.sessionSummaryPromptSha, /^[a-f0-9]{64}$/)
  assert.match(snap.memoryProcessing, /^[a-f0-9]{64}$/)
  assert.match(snap.safety, /^[a-f0-9]{64}$/)
  assert.equal(snap.safety, EXPECTED_SAFETY_COMBINED)
  assert.equal(snap.memoryProcessing, EXPECTED_MEMORY_PROCESSING_COMBINED)
  assert.equal(snap.sessionSummaryPromptSha, EXPECTED_SESSION_SUMMARY_PROMPT_SHA)
  assert.notEqual(snap.memoryProcessing, REJECTED_INCOMPLETE_MEMORY_PROCESSING_COMBINED)
  assert.equal(INTEGRITY_MANIFEST_ID, 'p38-integrity-1')
  assert.equal(PREVIOUS_INTEGRITY_MANIFEST_ID, 'p33h-integrity-1')
  assert.equal(P33H_INTEGRITY_MANIFEST_ID, 'p33h-integrity-1')
  assert.equal(P33H_MEMORY_PROCESSING_COMBINED, '0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28')
  assert.equal(P33G3_INTEGRITY_MANIFEST_ID, 'p33g3-integrity-1')
  assert.equal(P33G3_MEMORY_PROCESSING_COMBINED, '05b3c9a7d2c12b34f74bb860df309379e7beb4857b7b287862780c2f668db173')
  assert.equal(P33E_INTEGRITY_MANIFEST_ID, 'p33e-integrity-1')
  assert.equal(P33F_INTEGRITY_MANIFEST_ID, 'p33f-integrity-1')
  assert.equal(P33E_MEMORY_PROCESSING_COMBINED, '1402080fa2f5f0b7a8a9fe8c726cbabbd4cbeb2c0644afb242a933a61f8af8fe')
  assert.equal(P33F_MEMORY_PROCESSING_COMBINED, '3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622')
  assert.equal(PREVIOUS_MEMORY_PROCESSING_COMBINED, P33H_MEMORY_PROCESSING_COMBINED)
  assert.notEqual(snap.memoryProcessing, PREVIOUS_MEMORY_PROCESSING_COMBINED)
  const activated = assertActivatedIntegrity()
  assert.equal(activated.conversational, EXPECTED_CONVERSATIONAL_COMBINED)
})

test('unauthorized change to each integrity surface is detected', () => {
  const snap = computeIntegrity()
  const convTamper = combineWithOverride(CONVERSATIONAL_FILES, {
    ...snap.conversationalFiles,
    'lib/parle/prompts.js': 'deadbeef',
  })
  assert.notEqual(convTamper, snap.conversational)
  const memTamper = combineWithOverride(MEMORY_PROCESSING_FILES, {
    ...snap.memoryProcessingFiles,
    'lib/parle/livingProfile.js': 'deadbeef',
  })
  assert.notEqual(memTamper, snap.memoryProcessing)
  const safetyTamper = combineWithOverride(SAFETY_FILES, {
    ...snap.safetyFiles,
    'lib/chatSafety.js': 'deadbeef',
  })
  assert.notEqual(safetyTamper, snap.safety)
  assert.notEqual(EXTRACT_PROMPT, CANDIDATE_EXTRACT_PROMPT)
  assert.equal(EXTRACT_PROMPT.includes('p33c-extract-0.1'), false)
})

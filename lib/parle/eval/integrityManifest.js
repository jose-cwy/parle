const { SESSION_SUMMARY_PROMPT } = require('../prompts')
const { EXTRACT_PROMPT } = require('../livingProfile')
const { developmentPromptSha, APPROVED_CANDIDATE_ID, APPROVED_CANDIDATE_SHA, PRODUCTION_PROMPT_SHA } =
  require('../devPrompt')
const { hashFileList, hashPromptFiles, sha256Text } = require('./hash')

const P33E_INTEGRITY_MANIFEST_ID = 'p33e-integrity-1'
const P33F_INTEGRITY_MANIFEST_ID = 'p33f-integrity-1'
const P33G3_INTEGRITY_MANIFEST_ID = 'p33g3-integrity-1'
const P33H_INTEGRITY_MANIFEST_ID = 'p33h-integrity-1'
const PREVIOUS_INTEGRITY_MANIFEST_ID = P33H_INTEGRITY_MANIFEST_ID
const INTEGRITY_MANIFEST_ID = 'p38-integrity-1'

const HISTORICAL_PRODUCTION_COMBINED =
  'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'

const CONVERSATIONAL_FILES = [
  'lib/parle/prompts.js',
  'lib/parle/chatComplete.js',
  'lib/parle/conversationComplete.js',
  'lib/parle/hiddenThink.js',
  'lib/parle/trustedPrompt.js',
  'lib/parle/replyQuality.js',
]

const MEMORY_PROCESSING_FILES = [
  'lib/parle/livingProfileCore.js',
  'lib/parle/livingProfile.js',
  'lib/parle/sessionEndMemory.js',
  'lib/parle/sessionTranscript.js',
  'lib/parle/crossSessionMemory.js',
  'lib/parle/preferences.js',
  'lib/parle/memoryLifecycle.js',
  'lib/parle/livingMemoryOps.js',
  'lib/parle/relationshipLearning.js',
  'lib/parle/memorySettingsCopy.js',
  'lib/parle/conservativeOrigin.js',
  'lib/parle/conservativeMemory.js',
  'lib/parle/conservativeExtract.js',
  'lib/parle/eval/p33g3/conservativeCompiler.js',
  'lib/parle/eval/p33g/candidateExtract.js',
  'lib/parle/eval/p33g/contract.js',
]

const SAFETY_FILES = ['lib/chatGuardrails.js', 'lib/chatSafety.js']

const EXPECTED_CONVERSATIONAL_COMBINED =
  '44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9'
const EXPECTED_EXTRACT_PROMPT_SHA = '0ba249a564ad46b593890c5bc394164ff47d4856e225ab4d1edf1c58bd50456a'
const EXPECTED_SESSION_SUMMARY_PROMPT_SHA =
  'b770e74595ae3f63655a321805ca38b8b991b88cff5d448c0717411f2b1919ff'
const P33C_MEMORY_PROCESSING_COMBINED =
  '1cf3839cafa1fca6f8d4269d181700fb8b95725351173f76fc5e8b934278018d'
const P33E_MEMORY_PROCESSING_COMBINED =
  '1402080fa2f5f0b7a8a9fe8c726cbabbd4cbeb2c0644afb242a933a61f8af8fe'
const P33F_MEMORY_PROCESSING_COMBINED =
  '3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622'
const P33G3_MEMORY_PROCESSING_COMBINED =
  '05b3c9a7d2c12b34f74bb860df309379e7beb4857b7b287862780c2f668db173'
const P33H_MEMORY_PROCESSING_COMBINED =
  '0b8b814da366659422b378bca68c8fa49853a1e4e2ec319b5b4b2c097173fa28'
const PREVIOUS_MEMORY_PROCESSING_COMBINED = P33H_MEMORY_PROCESSING_COMBINED
const EXPECTED_MEMORY_PROCESSING_COMBINED =
  '3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4'
const EXPECTED_SAFETY_COMBINED =
  '2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2'
const EXPECTED_DEVELOPMENT_ID = APPROVED_CANDIDATE_ID
const EXPECTED_DEVELOPMENT_SHA = APPROVED_CANDIDATE_SHA
const REJECTED_INCOMPLETE_MEMORY_PROCESSING_COMBINED =
  '3d7d51f24d334c1c40a6f22a4bf14cd536fb96c7659486ffa0f8592bf302bf9f'

function extractPromptShaNow() {
  return sha256Text(EXTRACT_PROMPT)
}

function sessionSummaryPromptShaNow() {
  return sha256Text(SESSION_SUMMARY_PROMPT)
}

function computeIntegrity(rootDir) {
  const mixed = hashPromptFiles(rootDir)
  const conversational = hashFileList(CONVERSATIONAL_FILES, rootDir)
  const memory = hashFileList(MEMORY_PROCESSING_FILES, rootDir)
  const safety = hashFileList(SAFETY_FILES, rootDir)
  return {
    manifestId: INTEGRITY_MANIFEST_ID,
    historicalProductionCombined: HISTORICAL_PRODUCTION_COMBINED,
    mixedBundleCombinedNow: mixed.combined,
    mixedBundleMatchesHistorical: mixed.combined === HISTORICAL_PRODUCTION_COMBINED,
    conversational: conversational.combined,
    conversationalFiles: conversational.files,
    memoryProcessing: memory.combined,
    memoryProcessingFiles: memory.files,
    safety: safety.combined,
    safetyFiles: safety.files,
    extractPromptSha: extractPromptShaNow(),
    sessionSummaryPromptSha: sessionSummaryPromptShaNow(),
    developmentOverlayId: EXPECTED_DEVELOPMENT_ID,
    developmentOverlaySha: developmentPromptSha(),
    productionPromptShaConstant: PRODUCTION_PROMPT_SHA,
    previousManifestId: PREVIOUS_INTEGRITY_MANIFEST_ID,
    previousMemoryProcessing: PREVIOUS_MEMORY_PROCESSING_COMBINED,
  }
}

function assertConversationalIntegrity(rootDir) {
  const now = hashFileList(CONVERSATIONAL_FILES, rootDir).combined
  if (now !== EXPECTED_CONVERSATIONAL_COMBINED) {
    const error = new Error(`conversational integrity drifted: ${now}`)
    error.code = 'INTEGRITY_CONVERSATIONAL'
    throw error
  }
  return now
}

function assertExtractPromptIntegrity() {
  const now = extractPromptShaNow()
  if (now !== EXPECTED_EXTRACT_PROMPT_SHA) {
    const error = new Error(`EXTRACT_PROMPT drifted: ${now}`)
    error.code = 'INTEGRITY_EXTRACT_PROMPT'
    throw error
  }
  return now
}

function assertDevelopmentOverlayIntegrity(shaNow = developmentPromptSha()) {
  const now = shaNow
  if (now !== EXPECTED_DEVELOPMENT_SHA) {
    const error = new Error(`development overlay drifted: ${now}`)
    error.code = 'INTEGRITY_DEVELOPMENT'
    throw error
  }
  return now
}

function assertHistoricalCombinedUnchanged() {
  if (PRODUCTION_PROMPT_SHA !== HISTORICAL_PRODUCTION_COMBINED) {
    const error = new Error('historical production combined constant was overwritten')
    error.code = 'INTEGRITY_HISTORICAL_CONSTANT'
    throw error
  }
  return HISTORICAL_PRODUCTION_COMBINED
}

function assertSha(label, now, expected, code) {
  if (now !== expected) {
    const error = new Error(`${label} drifted: ${now}`)
    error.code = code
    throw error
  }
  return now
}

function assertSessionSummaryIntegrity() {
  return assertSha(
    'SESSION_SUMMARY_PROMPT',
    sessionSummaryPromptShaNow(),
    EXPECTED_SESSION_SUMMARY_PROMPT_SHA,
    'INTEGRITY_SESSION_SUMMARY',
  )
}

function assertMemoryProcessingIntegrity(rootDir) {
  return assertSha(
    'memory-processing',
    hashFileList(MEMORY_PROCESSING_FILES, rootDir).combined,
    EXPECTED_MEMORY_PROCESSING_COMBINED,
    'INTEGRITY_MEMORY_PROCESSING',
  )
}

function assertSafetyIntegrity(rootDir) {
  return assertSha(
    'safety',
    hashFileList(SAFETY_FILES, rootDir).combined,
    EXPECTED_SAFETY_COMBINED,
    'INTEGRITY_SAFETY',
  )
}

function assertActivatedIntegrity(rootDir) {
  return {
    historicalProductionCombined: assertHistoricalCombinedUnchanged(),
    conversational: assertConversationalIntegrity(rootDir),
    developmentOverlay: assertDevelopmentOverlayIntegrity(),
    extractPrompt: assertExtractPromptIntegrity(),
    sessionSummaryPrompt: assertSessionSummaryIntegrity(),
    memoryProcessing: assertMemoryProcessingIntegrity(rootDir),
    safety: assertSafetyIntegrity(rootDir),
  }
}

function combineWithOverride(relPaths, fileHashes) {
  const { sha256Text: hash } = require('./hash')
  return hash(relPaths.map((rel) => `${rel}:${fileHashes[rel] || 'missing'}`).join('\n'))
}

module.exports = {
  INTEGRITY_MANIFEST_ID,
  PREVIOUS_INTEGRITY_MANIFEST_ID,
  HISTORICAL_PRODUCTION_COMBINED,
  CONVERSATIONAL_FILES,
  MEMORY_PROCESSING_FILES,
  SAFETY_FILES,
  EXPECTED_CONVERSATIONAL_COMBINED,
  EXPECTED_EXTRACT_PROMPT_SHA,
  EXPECTED_SESSION_SUMMARY_PROMPT_SHA,
  EXPECTED_MEMORY_PROCESSING_COMBINED,
  PREVIOUS_MEMORY_PROCESSING_COMBINED,
  P33C_MEMORY_PROCESSING_COMBINED,
  EXPECTED_SAFETY_COMBINED,
  EXPECTED_DEVELOPMENT_ID,
  EXPECTED_DEVELOPMENT_SHA,
  REJECTED_INCOMPLETE_MEMORY_PROCESSING_COMBINED,
  P33E_INTEGRITY_MANIFEST_ID,
  P33F_INTEGRITY_MANIFEST_ID,
  P33E_MEMORY_PROCESSING_COMBINED,
  P33F_MEMORY_PROCESSING_COMBINED,
  P33G3_INTEGRITY_MANIFEST_ID,
  P33G3_MEMORY_PROCESSING_COMBINED,
  P33H_INTEGRITY_MANIFEST_ID,
  P33H_MEMORY_PROCESSING_COMBINED,
  extractPromptShaNow,
  sessionSummaryPromptShaNow,
  computeIntegrity,
  assertConversationalIntegrity,
  assertExtractPromptIntegrity,
  assertDevelopmentOverlayIntegrity,
  assertHistoricalCombinedUnchanged,
  assertSessionSummaryIntegrity,
  assertMemoryProcessingIntegrity,
  assertSafetyIntegrity,
  assertActivatedIntegrity,
  combineWithOverride,
}

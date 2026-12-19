const { execFileSync } = require('child_process')
const { PROMPT_HASH_FILES } = require('../constants')
const { sha256Text } = require('../hash')

/**
 * Git blob OIDs whose contents match docs/eval/p21/manifest.json prompts.files.
 * Eight files are the Phase 3 baseline blobs. The two memory files are the
 * 10 December 2026 blobs, which match the manifest and differ from HEAD.
 * Historical checks read these objects. They do not read the working tree.
 */
const HISTORICAL_PROMPT_BLOBS = {
  'lib/parle/prompts.js': 'e061b9268abdefbef7116e1bb44e8ccd79bd8a28',
  'lib/parle/chatComplete.js': '37b45ec6c6b8ca7e832b4319fd20ca894103adfa',
  'lib/parle/conversationComplete.js': 'a820732fc30ad1a22e2f920477fa491b9c406a96',
  'lib/parle/hiddenThink.js': 'd5060a214fb5d50a50d49335a58d8fa8cca27765',
  'lib/parle/trustedPrompt.js': '97d13502ee4acf760fd1e6db6c430b67b6ea72bf',
  'lib/parle/replyQuality.js': '4a7e067b03820051eb690b6c4f341daafebb5082',
  'lib/parle/livingProfileCore.js': '2e2f70c5e1531a8ab1ce60c477267f9136d16953',
  'lib/parle/crossSessionMemory.js': '91747fb9eefe4755018cd89b3c255d2905464e27',
  'lib/chatGuardrails.js': 'bf3cbd49ce910da0378ffcaf0473ab7003dc4600',
  'lib/chatSafety.js': '79953f331b5cac9725de052f3164f9cef6747c0d',
}

function readHistoricalOid(oid, rel = oid) {
  try {
    return execFileSync('git', ['cat-file', 'blob', oid], { maxBuffer: 20 * 1024 * 1024 })
  } catch (cause) {
    const error = new Error(`Historical blob ${oid} for ${rel} could not be read`)
    error.code = 'P21_HISTORICAL_BLOB_UNREADABLE'
    error.cause = cause
    throw error
  }
}

function readHistoricalBlob(rel) {
  const oid = HISTORICAL_PROMPT_BLOBS[rel]
  if (!oid) {
    const error = new Error(`No historical blob is recorded for ${rel}`)
    error.code = 'P21_HISTORICAL_BLOB_MISSING'
    throw error
  }
  return readHistoricalOid(oid, rel)
}

function hashHistoricalPromptBundle(overrides = {}) {
  const files = {}
  for (const rel of PROMPT_HASH_FILES) {
    const source = Object.prototype.hasOwnProperty.call(overrides, rel)
      ? overrides[rel]
      : readHistoricalBlob(rel)
    files[rel] = sha256Text(source)
  }
  return {
    files,
    combined: sha256Text(PROMPT_HASH_FILES.map((rel) => `${rel}:${files[rel]}`).join('\n')),
  }
}

module.exports = {
  HISTORICAL_PROMPT_BLOBS,
  readHistoricalBlob,
  readHistoricalOid,
  hashHistoricalPromptBundle,
}

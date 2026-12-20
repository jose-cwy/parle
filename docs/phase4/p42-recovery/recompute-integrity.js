const fs = require('fs')
const path = require('path')
const {
  computeIntegrity,
  assertActivatedIntegrity,
  INTEGRITY_MANIFEST_ID,
} = require('../../../lib/parle/eval/integrityManifest')
const { developmentPromptSha, APPROVED_CANDIDATE_ID, APPROVED_CANDIDATE_SHA } = require('../../../lib/parle/devPrompt')
const { verifyFreeze } = require('../../../lib/parle/eval/p21/livePilot')
const { assertFrozenCompiler, FROZEN_COMPILER_SHA } = require('../../../lib/parle/conservativeMemory')
const { compilerShaNow } = require('../../../lib/parle/eval/p33g3/freeze')
const conservativeExtract = require('../../../lib/parle/conservativeExtract')
const { CANDIDATE_ID, CANDIDATE_EXTRACT_SHA } = require('../../../lib/parle/eval/p33g3/freeze')

const EXPECTED = {
  overlayId: 'p22c-0.5',
  overlaySha: 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2',
  conversational: '44e5a12d7f66bac4760d6318141a753e0ff59e7103e58ee4d6e03aac044149a9',
  historicalId: 'p21-p2.1.0',
  historicalCombined: 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6',
  safety: '2576927572b9d8a7e27e2034089a317cf5b702a61ca9bc1f1cf32344104161b2',
  extractorId: 'p33g-extract-0.1',
  extractorSha: '58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d',
  compilerSha: 'ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545',
  manifestId: 'p38-integrity-1',
  memory: '3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4',
}

const root = path.join(__dirname, '..', '..', '..')
const computed = computeIntegrity(root)
const activated = assertActivatedIntegrity(root)
const freeze = verifyFreeze()
const compilerNow = compilerShaNow()
const compilerAssert = assertFrozenCompiler()
const extractAssert = conservativeExtract.assertFrozenCandidate()

const actual = {
  overlayId: APPROVED_CANDIDATE_ID,
  overlaySha: developmentPromptSha(),
  conversational: computed.conversational,
  historicalId: freeze.freezeId,
  historicalCombined: freeze.historicalPromptSha,
  currentMixedBundle: computed.mixedBundleCombinedNow,
  safety: computed.safety,
  extractorId: CANDIDATE_ID,
  extractorSha: extractAssert || CANDIDATE_EXTRACT_SHA,
  compilerSha: compilerNow,
  compilerAssert,
  frozenCompilerConstant: FROZEN_COMPILER_SHA,
  manifestId: INTEGRITY_MANIFEST_ID,
  memory: computed.memoryProcessing,
  productionPromptConstant: computed.productionPromptShaConstant,
  freeze,
  activated,
}

const checks = {
  overlayId: actual.overlayId === EXPECTED.overlayId,
  overlaySha: actual.overlaySha === EXPECTED.overlaySha,
  conversational: actual.conversational === EXPECTED.conversational,
  historicalId: actual.historicalId === EXPECTED.historicalId,
  historicalCombined: actual.historicalCombined === EXPECTED.historicalCombined,
  safety: actual.safety === EXPECTED.safety,
  extractorId: actual.extractorId === EXPECTED.extractorId,
  extractorSha: actual.extractorSha === EXPECTED.extractorSha,
  compilerSha: actual.compilerSha === EXPECTED.compilerSha && actual.compilerAssert === EXPECTED.compilerSha,
  manifestId: actual.manifestId === EXPECTED.manifestId,
  memory: actual.memory === EXPECTED.memory,
}

const out = {
  generatedAt: new Date().toISOString(),
  expected: EXPECTED,
  actual,
  checks,
  allMatch: Object.values(checks).every(Boolean),
}

fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
fs.writeFileSync(path.join(__dirname, 'evidence', 'frozen-integrity-recompute.json'), JSON.stringify(out, null, 2))
process.stdout.write(`${JSON.stringify({ allMatch: out.allMatch, checks, actual: {
  overlayId: actual.overlayId,
  overlaySha: actual.overlaySha,
  conversational: actual.conversational,
  historicalId: actual.historicalId,
  historicalCombined: actual.historicalCombined,
  currentMixedBundle: actual.currentMixedBundle,
  safety: actual.safety,
  extractorId: actual.extractorId,
  extractorSha: actual.extractorSha,
  compilerSha: actual.compilerSha,
  manifestId: actual.manifestId,
  memory: actual.memory,
} }, null, 2)}\n`)
if (!out.allMatch) process.exit(1)

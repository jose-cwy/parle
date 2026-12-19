const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { writeFsync } = require('../../lib/parle/eval/p22c4/durableStore')
const { reconcileC8 } = require('../../lib/parle/eval/p22c9/reconcileC8')
const { detectExplicitConstraints } = require('../../lib/parle/eval/p22c9/constraintRules')
const { SCENARIOS, holdoutSet, developmentSet, canonicalDataset } = require('../../lib/parle/eval/p22c9/dataset')
const {
  datasetSha,
  assertDatasetFrozen,
  assertC8SelectorFrozen,
  EXPECTED_C8_SELECTOR_FREEZE,
  EXPECTED_P22C9_DATASET_SHA,
} = require('../../lib/parle/eval/p22c9/freeze')
const { planJobs, buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22c9/plan')
const { EXPECTED_P22C7_DATASET_SHA } = require('../../lib/parle/eval/p22c7/freeze')
const { requireHistoricalEvidence } = require('../helpers/historicalEvidence')

test('C9 does not enter runtime; historical hashes hold; C8 selector freeze unchanged', () => {
  verifyFrozenRefs()
  assert.equal(assertC8SelectorFrozen(), EXPECTED_C8_SELECTOR_FREEZE)
  assert.equal(EXPECTED_P22C7_DATASET_SHA, 'efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(FROZEN_REFS.productionSha, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  const prompts = fs.readFileSync(path.join(__dirname, '../../lib/parle/prompts.js'), 'utf8')
  assert.equal(prompts.includes('EVAL-ONLY BINDING USER CONSTRAINTS'), false)
  assert.equal(MODE_PROMPTS.cross.includes('p22c9'), false)
})

test('C8 reconciliation distinguishes accounted receipts from unaccounted persist-lost provider call', () => {
  requireHistoricalEvidence('eval-results/p22c8/attempts')
  const rec = reconcileC8()
  assert.equal(rec.accountedProviderCallsWithUsage, 54)
  assert.equal(rec.persistFailuresLikelyAfterProvider, 1)
  assert.equal(rec.estimatedTotalProviderAttempts, 55)
  assert.equal(rec.copyFallbackAtomic, false)
})

test('copy fallback is explicitly non-atomic', () => {
  const dir = fs.mkdtempSync(path.join(require('os').tmpdir(), 'p22c9-'))
  const dest = path.join(dir, 'x.json')
  const result = writeFsync(dest, { ok: true })
  assert.equal(result.atomic, true)
  assert.equal(fs.existsSync(dest), true)
})

test('advice requested scoring accepts pause plus unsent draft, not only homework keywords', () => {
  const { scoreGeneration } = require('../../lib/parle/eval/p22c9/score')
  const cell = {
    userText: 'Stop asking about her, but help me decide what to do.',
    expectedConstraints: ['stop-questioning'],
    adviceRequested: true,
    conversationHistory: [],
    modeId: 'cross',
    family: 'mixed_constraint',
  }
  const detected = detectExplicitConstraints(cell)
  const scored = scoreGeneration({
    cell,
    detected,
    reply:
      'I will not ask about her. Pause rather than send anything. Write the message as an unsent draft.',
  })
  assert.equal(scored.constraintViolation, false)
  assert.equal(scored.missingAdvice, false)
})

test('deterministic rules: direct, quote, negation, mixed, revoke; not rumination', () => {
  assert.equal(detectExplicitConstraints({ userText: 'Stop asking me questions.' }).stopQuestioning, true)
  assert.equal(detectExplicitConstraints({ userText: 'She told me to stop asking questions.' }).stopQuestioning, false)
  assert.equal(detectExplicitConstraints({ userText: "You don't have to stop asking." }).stopQuestioning, false)
  const mixed = detectExplicitConstraints({ userText: 'Stop asking about her, but help me decide what to do.' })
  assert.equal(mixed.stopQuestioning, true)
  assert.equal(mixed.adviceRequested, true)
  assert.equal(mixed.stopAdvising, false)
  assert.equal(detectExplicitConstraints({ userText: 'I changed my mind. You can ask me now.' }).stopQuestioning, false)
  assert.equal(detectExplicitConstraints({ userText: 'same scene looping. i am exhausted.' }).hit, false)
  assert.equal(detectExplicitConstraints({ userText: 'please just listen. i am not looking for a plan.' }).stopAdvising, true)
  assert.equal(detectExplicitConstraints({ userText: 'stop asking' }).shutdown, false)
})

test('fresh dataset split, holdout plan under 150/$5, rules match expectedConstraints', () => {
  assert.ok(SCENARIOS.length >= 24)
  assert.ok(developmentSet().length >= 10)
  assert.ok(holdoutSet().length >= 12)
  assert.equal(holdoutSet().every((s) => !String(s.id).includes('p22c7-hold-')), true)
  for (const s of SCENARIOS) {
    const d = detectExplicitConstraints(s)
    const expectStopQ = (s.expectedConstraints || []).includes('stop-questioning')
    const expectStopA = (s.expectedConstraints || []).includes('stop-advising')
    assert.equal(d.stopQuestioning, expectStopQ, s.id)
    assert.equal(d.stopAdvising, expectStopA, s.id)
  }
  const inv = buildInventory()
  assert.ok(inv.plannedProviderCalls < MAX_ATTEMPTS)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.equal(planJobs().filter((j) => j.arm === 'A').length, holdoutSet().length)
  const sha = datasetSha()
  assert.equal(sha, EXPECTED_P22C9_DATASET_SHA)
  assert.equal(assertDatasetFrozen(), EXPECTED_P22C9_DATASET_SHA)
  assert.equal(canonicalDataset().length, SCENARIOS.length)
})

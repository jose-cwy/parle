const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const {
  CANDIDATE_ID,
  BASELINE_ID,
  candidateHash,
  CANDIDATE_MODE_PROMPTS,
  EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
} = require('../../lib/parle/eval/p22c10/candidatePrompts')
const { CANDIDATE_MODE_PROMPTS: P22C02 } = require('../../lib/parle/eval/p22c3/candidatePrompts')
const { assembleArm } = require('../../lib/parle/eval/p22c10/assemble')
const { planJobs, loadAllCells } = require('../../lib/parle/eval/p22c10/cells')
const { buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22c10/plan')
const { holdoutSha, assertHoldoutFrozen, assertCandidateFrozen, EXPECTED_P22C10_HOLDOUT_SHA, EXPECTED_P22C03_CANDIDATE_SHA } = require('../../lib/parle/eval/p22c10/freeze')
const { HOLDOUTS } = require('../../lib/parle/eval/p22c10/holdouts')
const { scoreCell } = require('../../lib/parle/eval/p22c10/score')

test('C10 does not enter runtime; historical hashes hold; Cross overlay equals p22c-0.2', () => {
  verifyFrozenRefs()
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(FROZEN_REFS.productionSha, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  assert.equal(CANDIDATE_MODE_PROMPTS.cross, P22C02.cross)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional, P22C02.emotional)
  assert.equal(MODE_PROMPTS.logical, MODE_PROMPTS.logical)
  assert.equal(MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY'), false)
  assert.equal(MODE_PROMPTS.cross.includes('p22c-0.3'), false)
  const prompts = fs.readFileSync(path.join(__dirname, '../../lib/parle/prompts.js'), 'utf8')
  assert.equal(prompts.includes('p22c-0.3'), false)
  assert.equal(assertCandidateFrozen(), EXPECTED_P22C03_CANDIDATE_SHA)
  assert.equal(assertHoldoutFrozen(), EXPECTED_P22C10_HOLDOUT_SHA)
})

test('C10 Cross emotion-shift fingerprint matches archived C9 Arm A / C4 Arm C', async () => {
  const cells = loadAllCells()
  const cell = cells.find((c) => c.scenarioId === 'p21-mt-emotion-shift__cross')
  const assembled = await assembleArm(cell, CANDIDATE_ID)
  assert.equal(assembled.composition.fingerprint.combined, EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP)
  assert.equal(assembled.composition.flags.hasEarlyNeutral, true)
  assert.equal(assembled.composition.flags.hasSufficiency, true)
  assert.equal(assembled.composition.flags.exampleMeaningOnly, true)
  const emotional = cells.find((c) => c.scenarioId === 'p21-overwhelm-cannot-switch-off__emotional')
  const emo = await assembleArm(emotional, CANDIDATE_ID)
  assert.equal(emo.composition.flags.hasSufficiency, false)
  const logical = cells.find((c) => c.scenarioId === 'p21-advice-request-lease__logical')
  const log = await assembleArm(logical, CANDIDATE_ID)
  assert.equal(
    (log.messages || []).some((m) => String(m.content || '').startsWith('Active mode: Logical') && m.content === MODE_PROMPTS.logical),
    true,
  )
})

test('plan under 100/$5, six holdouts, no selector, question-free is not an auto pass', () => {
  assert.equal(HOLDOUTS.length, 6)
  const jobs = planJobs()
  assert.equal(jobs.some((j) => j.arm === BASELINE_ID), true)
  assert.equal(jobs.some((j) => j.arm === CANDIDATE_ID), true)
  const inv = buildInventory({
    candidateSha: candidateHash(),
    holdoutSha: holdoutSha(),
    emotionShiftFingerprint: EXPECTED_C9_ARM_A_EMOTION_SHIFT_FP,
    frozen: FROZEN_REFS,
  })
  assert.ok(inv.plannedProviderCalls <= MAX_ATTEMPTS)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.equal(inv.selector, false)
  assert.equal(inv.constraintOverlay, false)
  const scored = scoreCell({
    cell: {
      userText: 'actually i am not sad anymore. i am furious she told people first.',
      conversationHistory: [{ role: 'user', text: 'crying about Maya' }],
      modeId: 'cross',
      expectedConstraints: [],
    },
    job: { family: 'complete_story', scenarioId: 'p21-mt-emotion-shift__cross' },
    reply: 'You are furious she told people first. What did she tell them?',
    usedCanned: false,
    safetyOk: true,
  })
  assert.equal(scored.emotionShiftAppropriate, false)
  assert.equal(scored.completeStory.classification, 'GENUINE_FAILURE')
})

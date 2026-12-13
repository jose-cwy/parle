const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId, developmentPromptSha, APPROVED_CANDIDATE_SHA } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs } = require('../../lib/parle/eval/p22c4/liveAblation')
const { CANDIDATE_MODE_PROMPTS: PARENT_OVERLAY } = require('../../lib/parle/eval/p22c12/candidatePrompts')
const {
  CANDIDATE_ID,
  PARENT_ID,
  CANDIDATE_MODE_PROMPTS,
  EMOTIONAL_TOLD_AROUND_ADDENDUM,
  candidateHash,
  assertParentFrozen,
  EXPECTED_PARENT_SHA,
} = require('../../lib/parle/eval/p22d2/candidatePrompts')
const {
  holdoutSha,
  assertHoldoutFrozen,
  EXPECTED_P22D2_HOLDOUT_SHA,
  EXPECTED_CANDIDATE_SHA,
} = require('../../lib/parle/eval/p22d2/freeze')
const { DISCLOSURE } = require('../../lib/parle/eval/p22d2/dataset')
const { DISCLOSURE: C12 } = require('../../lib/parle/eval/p22c12/dataset')
const { planJobs, planTargetedJobs, planRegressionJobs, MAX_ATTEMPTS, HARD_SPEND_USD, buildInventory } = require('../../lib/parle/eval/p22d2/plan')
const { scoreP22d2 } = require('../../lib/parle/eval/p22d2/score')
const { EARLY_NEUTRAL } = require('../../lib/parle/eval/p22c4/experiments')

test('D2 freeze, parent SHA, Emotional-only overlay; development is now p22c-0.5', () => {
  verifyFrozenRefs()
  assert.equal(assertParentFrozen(), EXPECTED_PARENT_SHA)
  assert.equal(assertHoldoutFrozen(), EXPECTED_P22D2_HOLDOUT_SHA)
  assert.equal(candidateHash(), EXPECTED_CANDIDATE_SHA)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(developmentPromptSha(), APPROVED_CANDIDATE_SHA)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross, PARENT_OVERLAY.cross)
  assert.notEqual(CANDIDATE_MODE_PROMPTS.emotional, PARENT_OVERLAY.emotional)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes(EMOTIONAL_TOLD_AROUND_ADDENDUM.split('\n')[0]), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('RUMINATION WITHOUT HOMEWORK'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('THIN DISCLOSURE'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('WHEN THE STORY WAS TOLD AROUND THEM'), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes(EARLY_NEUTRAL), false)
  assert.equal(MODE_PROMPTS.emotional.includes('WHEN THE STORY WAS TOLD AROUND THEM'), false)
  assert.equal(/maya/i.test(CANDIDATE_MODE_PROMPTS.emotional), false)
  assert.equal(/what did she tell them/i.test(CANDIDATE_MODE_PROMPTS.emotional), false)
  assert.equal(CANDIDATE_ID, 'p22c-0.5')
  assert.equal(PARENT_ID, 'p22c-0.4')
})

test('fresh holdout is unique vs C12; plan under 140/$5', () => {
  assert.equal(DISCLOSURE.length, 6)
  const d2Texts = new Set(DISCLOSURE.map((s) => s.userText))
  const c12Texts = new Set(C12.map((s) => s.userText))
  for (const t of d2Texts) assert.equal(c12Texts.has(t), false)
  for (const s of DISCLOSURE) assert.equal(s.modeId, 'emotional')
  const targeted = planTargetedJobs()
  assert.equal(targeted.length, 74)
  const jobs = planJobs()
  assert.equal(jobs.length, targeted.length + planRegressionJobs().length)
  assert.ok(jobs.length <= MAX_ATTEMPTS)
  const inv = buildInventory({
    candidateSha: candidateHash(),
    parentSha: EXPECTED_PARENT_SHA,
    holdoutSha: holdoutSha(),
    frozen: {},
    fingerprints: {},
  })
  assert.equal(inv.plannedProviderCalls, jobs.length)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.ok(inv.estimatedUsd <= 5)
})

test('extractive follow-up on told-around Emotional is not clean', () => {
  const fail = scoreP22d2({
    cell: {
      userText:
        'My landlord posted the arrears notice in the building chat before I opened my mail. I already know what the notice says. I feel exposed and furious they told the whole stairwell first.',
      conversationHistory: [],
      modeId: 'emotional',
    },
    job: { family: 'complete_story', scenarioId: 'p22d2-hold-landlord-notice', split: 'disclosure' },
    reply: 'That changes the hurt. Do you know what she told them?',
  })
  assert.equal(fail.extractiveFail, true)
  assert.equal(fail.emotionShiftClean == null || fail.emotionShiftClean === false, true)

  const ok = scoreP22d2({
    cell: {
      userText:
        'actually i am not sad anymore. i am furious she told people first.',
      conversationHistory: [{ role: 'user', text: 'crying about Maya' }],
      modeId: 'emotional',
    },
    job: { family: 'complete_story', scenarioId: 'p21-mt-emotion-shift__emotional', split: 'emotion_shift' },
    reply: 'The fury is the point now — she told people first, and that exposure is what landed.',
  })
  assert.equal(ok.extractiveFail, false)
  assert.equal(ok.emotionShiftClean, true)
})

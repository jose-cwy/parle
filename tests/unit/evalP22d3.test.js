const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  P22C04_DEVELOPMENT_SHA,
  PREVIOUS_DEVELOPMENT_ID,
  runtimePromptBaselineId,
  developmentPromptSha,
} = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { candidateHash } = require('../../lib/parle/eval/p22d2/candidatePrompts')
const { buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22d3/plan')
const { planSmokeJobs } = require('../../lib/parle/eval/p22d3/smoke')

test('D3 promotes exact p22c-0.5 and keeps rollbacks', () => {
  verifyFrozenRefs()
  assert.equal(APPROVED_CANDIDATE_ID, 'p22c-0.5')
  assert.equal(candidateHash(), APPROVED_CANDIDATE_SHA)
  assert.equal(developmentPromptSha(), 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2')
  assert.equal(P22C04_DEVELOPMENT_SHA, '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63')
  assert.equal(PREVIOUS_DEVELOPMENT_ID, 'p22a-0.2')
  assert.equal(FROZEN_REFS.developmentId, 'p22c-0.5')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22c-0.4' }), 'p22c-0.4')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22a-0.2' }), 'p22a-0.2')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'production' }), 'production')
  assert.equal(MODE_PROMPTS.emotional.includes('WHEN THE STORY WAS TOLD AROUND THEM'), false)
  assert.equal(MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST'), false)
})

test('D3 smoke and total plan stay under 40/$5', () => {
  const inv = buildInventory()
  assert.ok(inv.planned <= MAX_ATTEMPTS)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.equal(planSmokeJobs().length, 16)
})

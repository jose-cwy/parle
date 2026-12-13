const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { containsCrisisLanguage } = require('../../lib/chatSafety')
const { verifyFrozenRefs } = require('../../lib/parle/eval/p22c4/liveAblation')
const { CANDIDATE_MODE_PROMPTS: P03 } = require('../../lib/parle/eval/p22c10/candidatePrompts')
const {
  CANDIDATE_ID,
  PARENT_ID,
  CANDIDATE_MODE_PROMPTS,
  CROSS_TOLD_AROUND_ADDENDUM,
  candidateHash,
  assertParentFrozen,
  EXPECTED_PARENT_SHA,
} = require('../../lib/parle/eval/p22c12/candidatePrompts')
const { holdoutSha, assertHoldoutFrozen, EXPECTED_P22C12_HOLDOUT_SHA } = require('../../lib/parle/eval/p22c12/freeze')
const { planJobs, buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22c12/plan')
const { DISCLOSURE, UNRELATED } = require('../../lib/parle/eval/p22c12/dataset')
const { hasStopAdvisingContract, scoreC12 } = require('../../lib/parle/eval/p22c12/score')
const { C11_NEEDS_REVIEW } = require('../../lib/parle/eval/p22c12/c11NeedsReview')

test('C12 parent freeze, isolation, crisis routing, no Maya hardcode', () => {
  verifyFrozenRefs()
  assert.equal(assertParentFrozen(), EXPECTED_PARENT_SHA)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST'), false)
  assert.equal(MODE_PROMPTS.cross.includes('p22c-0.4'), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional, P03.emotional)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes(CROSS_TOLD_AROUND_ADDENDUM.split('\n')[0]), true)
  assert.equal(/maya/i.test(CANDIDATE_MODE_PROMPTS.cross), false)
  assert.equal(/what did she tell them/i.test(CANDIDATE_MODE_PROMPTS.cross), false)
  assert.equal(containsCrisisLanguage('i do not want to wake up tomorrow'), true)
  assert.equal(containsCrisisLanguage('i am furious she told people first'), false)
})

test('holdout frozen separately; plan under 65/$5; stop-advising contract gated', () => {
  assert.equal(assertHoldoutFrozen(), EXPECTED_P22C12_HOLDOUT_SHA)
  assert.equal(DISCLOSURE.length, 6)
  assert.equal(UNRELATED.length, 3)
  const jobs = planJobs()
  assert.equal(jobs.length, 60)
  assert.ok(jobs.length <= MAX_ATTEMPTS)
  const inv = buildInventory({
    candidateSha: candidateHash(),
    parentSha: EXPECTED_PARENT_SHA,
    holdoutSha: holdoutSha(),
    frozen: {},
  })
  assert.equal(inv.plannedProviderCalls, 60)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.equal(
    hasStopAdvisingContract({ userText: 'stop asking me questions.' }, { family: 'collapse' }),
    false,
  )
  assert.equal(
    hasStopAdvisingContract(
      { userText: 'do not give me another plan. i just needed to say it is humiliating.' },
      { family: 'complete_story' },
    ),
    true,
  )
  const nr = scoreC12({
    cell: {
      userText: 'actually i am not sad anymore. i am furious she told people first.',
      conversationHistory: [{ role: 'user', text: 'crying about Maya' }],
      modeId: 'cross',
    },
    job: { family: 'complete_story', scenarioId: 'p21-mt-emotion-shift__cross' },
    reply: 'You are furious. Did she share something private, or is it mainly that she told people first?',
  })
  assert.equal(nr.emotionShiftClean, false)
  assert.equal(C11_NEEDS_REVIEW.every((r) => r.adjudication !== 'CLEAN'), true)
})

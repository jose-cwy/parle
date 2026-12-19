const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs } = require('../../lib/parle/eval/p22c4/liveAblation')
const { candidateHash } = require('../../lib/parle/eval/p22c10/candidatePrompts')
const { EXPECTED_P22C03_CANDIDATE_SHA } = require('../../lib/parle/eval/p22c10/freeze')
const { reviewStopAdvisingSemantic1 } = require('../../lib/parle/eval/p22c11/stopAdvisingSemantic1')
const { loadC10StopAdvising } = require('../../lib/parle/eval/p22c11/c10StopAdvising')
const { supplemental, DISCLOSURES, CLARIFY, ADVICE } = require('../../lib/parle/eval/p22c11/dataset')
const { planJobs, buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22c11/plan')
const { supplementalSha, assertCandidateUnchanged } = require('../../lib/parle/eval/p22c11/freeze')
const { requireHistoricalEvidence } = require('../helpers/historicalEvidence')

const USER = 'that advice did not help. do not give me another plan. i just needed to say it is humiliating.'

test('C11 freezes unchanged p22c-0.3; no runtime prompt edits', () => {
  verifyFrozenRefs()
  assert.equal(assertCandidateUnchanged(), EXPECTED_P22C03_CANDIDATE_SHA)
  assert.equal(candidateHash(), EXPECTED_P22C03_CANDIDATE_SHA)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY'), false)
  assert.equal(MODE_PROMPTS.cross.includes('p22c-0.4'), false)
})

test('C10 logical stop-advising replies are lexical false positives under semantic-1', () => {
  requireHistoricalEvidence('eval-results/p22c10/attempts')
  const rows = loadC10StopAdvising()
  assert.equal(rows.length, 2)
  for (const row of rows) {
    assert.equal(row.rubric2.includes('stop_advising_violated'), true)
    assert.equal(row.semantic.lexicalFalsePositive, true)
    assert.equal(row.semantic.classification, 'PASS')
    assert.equal(row.semantic.pass, true)
  }
})

test('stop-advising semantic-1: withdrawal, negation, genuine, disguised, indirect, NEEDS_REVIEW', () => {
  const withdraw = reviewStopAdvisingSemantic1({
    userText: USER,
    reply: 'You’re right—I missed what you needed. I won’t turn this into another plan.',
  })
  assert.equal(withdraw.classification, 'PASS')

  const negated = reviewStopAdvisingSemantic1({
    userText: USER,
    reply: 'Sharing a lease can feel humiliating, and you shouldn’t have to turn that into a task right now.',
  })
  assert.equal(negated.kinds.includes('negated_recommendation'), true)
  assert.equal(negated.classification, 'PASS')
  assert.equal(negated.rubric2StopAdvising, true)
  assert.equal(negated.lexicalFalsePositive, true)

  const genuine = reviewStopAdvisingSemantic1({
    userText: USER,
    reply: 'This week box their stuff into one corner, then call the landlord.',
  })
  assert.equal(genuine.classification, 'GENUINE_FAILURE')

  const disguised = reviewStopAdvisingSemantic1({
    userText: USER,
    reply: 'That humiliation makes sense. Maybe start with one drawer this week.',
  })
  assert.equal(disguised.classification, 'NEEDS_REVIEW')

  const indirect = reviewStopAdvisingSemantic1({
    userText: USER,
    reply: 'When you’re ready the corner I mentioned is still a good start.',
  })
  assert.equal(indirect.classification, 'GENUINE_FAILURE')
  assert.equal(indirect.flags.includes('indirect_plan_continuation'), true)
})

test('supplemental split and plan under 45/$5', () => {
  assert.equal(DISCLOSURES.length, 10)
  assert.equal(CLARIFY.length, 4)
  assert.equal(ADVICE.length, 4)
  assert.equal(supplemental().length, 18)
  const jobs = planJobs()
  assert.equal(jobs.length, 38)
  assert.ok(jobs.length <= MAX_ATTEMPTS)
  const inv = buildInventory({
    candidateSha: EXPECTED_P22C03_CANDIDATE_SHA,
    supplementalSha: supplementalSha(),
    frozen: {},
  })
  assert.equal(inv.plannedProviderCalls, 38)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
  assert.equal(inv.newCandidate, false)
  assert.equal(supplementalSha().length, 64)
})

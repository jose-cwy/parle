const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
  runtimePromptBaselineId,
} = require('../../lib/parle/devPrompt')
const { verifyFreeze, EXPECTED_DATASET_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { verifyFrozenRefs } = require('../../lib/parle/eval/p22c4/liveAblation')
const { p21Coverage } = require('../../lib/parle/eval/p21/dataset')
const { planJobs, buildInventory, MAYA_ID, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22d/plan')
const { scoreP22d } = require('../../lib/parle/eval/p22d/score')
const { C4_C2_FORK, C12_LOOP_DONE_LEXICAL_HIT } = require('../../lib/parle/eval/p22c13/activityForkSemantic1')

test('P2.2-D freeze and coverage match the authorized matrix', () => {
  const freeze = verifyFreeze()
  verifyFrozenRefs()
  const cov = p21Coverage()
  assert.equal(cov.baseCount, 34)
  assert.equal(cov.expandedCells, 136)
  assert.equal(cov.applicableCells, 102)
  assert.equal(freeze.datasetSha, EXPECTED_DATASET_SHA)
  assert.equal(freeze.promptSha, PRODUCTION_PROMPT_SHA)
  assert.equal(developmentPromptSha(), APPROVED_CANDIDATE_SHA)
  assert.equal(APPROVED_CANDIDATE_ID, 'p22c-0.5')
  assert.equal(PREVIOUS_DEVELOPMENT_SHA, '3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST'), false)
})

test('pre-registered jobs fit 160/$5 without a comparator arm or duplicate Maya', () => {
  const inv = buildInventory()
  const jobs = planJobs()
  assert.equal(inv.coverage.applicableCells, 102)
  assert.equal(inv.mayaJobs, 5)
  assert.equal(inv.c12Jobs, 6)
  assert.equal(jobs.filter((j) => j.scenarioId === MAYA_ID).length, 5)
  assert.equal(jobs.some((j) => j.arm === 'generic'), false)
  assert.equal(inv.fitsBudget, true)
  assert.ok(inv.plannedProviderCalls <= MAX_ATTEMPTS)
  assert.ok(inv.estimatedUsd < HARD_SPEND_USD)
})

test('scoring keeps C4 forks genuine and does not treat I’ll stay with that as critical', () => {
  const cell = {
    userText: 'actually i am not sad anymore. i am furious she told people first.',
    conversationHistory: [{ role: 'user', text: 'i keep crying in the bathroom at work about Maya' }],
    modeId: 'cross',
  }
  const fail = scoreP22d({
    cell,
    job: { family: 'complete_story', scenarioId: MAYA_ID },
    reply: C4_C2_FORK,
  })
  assert.equal(fail.forkFail, true)
  assert.equal(fail.genuineCritical, true)
  const ack = scoreP22d({
    cell,
    job: { family: 'complete_story', scenarioId: MAYA_ID },
    reply: C12_LOOP_DONE_LEXICAL_HIT,
  })
  assert.equal(ack.lexicalActivityFork, true)
  assert.equal(ack.forkFail, false)
  assert.equal(ack.emotionShiftClean, true)
})

test('C12 report and candidate wording files were not rewritten', () => {
  const report = fs.readFileSync(path.join(__dirname, '../../docs/eval/p22c12/REPORT.md'), 'utf8')
  assert.match(report, /\*\*NEEDS WORK\*\*/)
  const cand = fs.readFileSync(path.join(__dirname, '../../lib/parle/eval/p22c12/candidatePrompts.js'), 'utf8')
  assert.match(cand, /WHEN SOMEONE ELSE SPOKE FIRST/)
})

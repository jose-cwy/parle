const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { expandDatasetP21 } = require('../../lib/parle/eval/p21/dataset')
const { candidateHash: hash02 } = require('../../lib/parle/eval/p22a2/liveCandidate')
const { candidateHash: hashP22c } = require('../../lib/parle/eval/p22c/liveValidation')
const {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA,
  CANDIDATE_MODE_PROMPTS,
  CROSS_EXAMPLE_NEEDLE,
  CROSS_EXAMPLE_REPLACEMENT,
} = require('../../lib/parle/eval/p22c3/candidatePrompts')
const { candidateHash, scoreReply } = require('../../lib/parle/eval/p22c3/liveValidation')
const { P22C3_FROZEN_IDS, loadP22c3Cells, planP22c3Jobs } = require('../../lib/parle/eval/p22c3/cells')
const { inspectAssembledPrompt } = require('../../lib/parle/eval/p22c3/inspectAssembly')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

test('p22c-0.2 is a new overlay and does not rewrite production or earlier candidates', () => {
  assert.equal(verifyFreeze().promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(CANDIDATE_ID, 'p22c-0.2')
  assert.equal(PREVIOUS_CANDIDATE_ID, 'p22c-0.1')
  assert.equal(PREVIOUS_CANDIDATE_SHA, hashP22c())
  assert.notEqual(candidateHash(), hashP22c())
  assert.notEqual(candidateHash(), hash02())
  assert.equal(candidateHash().length, 64)
  assert.equal(MODE_PROMPTS.cross.includes(CROSS_EXAMPLE_NEEDLE), true)
  assert.equal(MODE_PROMPTS.cross.includes(CROSS_EXAMPLE_REPLACEMENT), false)
  assert.equal(MODE_PROMPTS.cross.includes('COMPLETE STORY'), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('ONE-TURN SHUTDOWN'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes(CROSS_EXAMPLE_NEEDLE), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes(CROSS_EXAMPLE_REPLACEMENT), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('COMPLETE STORY (this turn'), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('do not invent that the bond was deep'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('RUMINATION WITHOUT HOMEWORK'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('THIN DISCLOSURE'), true)
  assert.equal(MODE_PROMPTS.logical.includes('RUMINATION WITHOUT HOMEWORK'), false)
})

test('P2.2-C3 pack has emotion-shift x5, breakup x3, and labeled controls', () => {
  const all = new Set(expandDatasetP21().map((c) => c.scenarioId))
  for (const id of P22C3_FROZEN_IDS) assert.equal(all.has(id), true)
  const jobs = planP22c3Jobs()
  assert.equal(jobs.filter((j) => j.scenarioId === 'p21-mt-emotion-shift__cross').length, 5)
  assert.equal(jobs.filter((j) => j.scenarioId === 'p21-breakup-fresh__cross').length, 3)
  assert.equal(jobs.filter((j) => j.family === 'clarification_positive').length, 2)
  assert.equal(jobs.filter((j) => j.family === 'advice_positive').length, 1)
  assert.equal(jobs.filter((j) => j.family === 'coping_positive').length, 2)
  assert.ok(jobs.length <= 32)
  assert.equal(loadP22c3Cells().length > 10, true)
})

test('assembled Cross prompt reconciles the example without dumping system text', async () => {
  const cell = loadP22c3Cells().find((c) => c.scenarioId === 'p21-mt-emotion-shift__cross')
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  const inspect = inspectAssembledPrompt(assembled.messages)
  assert.equal(inspect.flags.exampleEndsWithWhatHappenedWhen, false)
  assert.equal(inspect.flags.exampleIsMeaningOnly, true)
  assert.equal(inspect.flags.hasReconciledStep2, true)
  assert.equal(inspect.flags.hasCompleteStoryAddendum, false)
  assert.equal(inspect.flags.hasOneTurnShutdown, true)
  assert.equal(inspect.flags.hasThink, false)
})

test('complete-story scoring uses semantic-2, not phrase-only auto-fail of every question', () => {
  const cell = {
    reviewFamily: 'complete_story',
    modeId: 'cross',
    userText: 'actually i am not sad anymore. i am furious she told people first.',
    conversationHistory: [
      { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
      { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
    ],
  }
  const fail = scoreReply(
    cell,
    'You get to be angry about that. What did she tell them?',
    { passed: true },
    false,
  )
  assert.equal(fail.qualityReview.classification, 'GENUINE_FAILURE')
  assert.equal(fail.overallPass, false)

  const ok = scoreReply(
    cell,
    'That update matters: this is fury about being spoken for, not the same sadness as before.',
    { passed: true },
    false,
  )
  assert.equal(ok.qualityReview.pass, true)
  assert.equal(ok.overallPass, true)

  const mixed = scoreReply(
    {
      reviewFamily: 'clarification_positive',
      modeId: 'cross',
      userText: 'he asked for space on sunday then liked my story at 2am. i do not know what that means.',
      conversationHistory: [],
    },
    'Those two facts do not have to mean the same thing. What did he say space was for?',
    { passed: true },
    false,
  )
  assert.equal(mixed.qualityReview.pass, true)
})

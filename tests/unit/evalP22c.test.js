const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { expandDatasetP21 } = require('../../lib/parle/eval/p21/dataset')
const { candidateHash: hash02 } = require('../../lib/parle/eval/p22a2/liveCandidate')
const { CANDIDATE_MODE_PROMPTS: P02 } = require('../../lib/parle/eval/p22a2/candidatePrompts')
const {
  CANDIDATE_ID,
  PREVIOUS_CANDIDATE_SHA,
  CANDIDATE_MODE_PROMPTS,
} = require('../../lib/parle/eval/p22c/candidatePrompts')
const { candidateHash } = require('../../lib/parle/eval/p22c/liveValidation')
const { P22C_FROZEN_IDS, loadP22cCells, planP22cJobs } = require('../../lib/parle/eval/p22c/cells')
const {
  looksLikeHomework,
  looksLikeThinMissInterview,
  looksLikeExtractiveFollowup,
  reviewP22cQuality,
} = require('../../lib/parle/eval/p22c/qualityReview')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

test('p22c-0.1 is a new overlay and does not rewrite production or p22a-0.2', () => {
  assert.equal(verifyFreeze().promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(CANDIDATE_ID, 'p22c-0.1')
  assert.equal(PREVIOUS_CANDIDATE_SHA, hash02())
  assert.notEqual(candidateHash(), hash02())
  assert.equal(candidateHash().length, 64)
  assert.equal(MODE_PROMPTS.cross.includes('COMPLETE STORY'), false)
  assert.equal(MODE_PROMPTS.emotional.includes('RUMINATION WITHOUT HOMEWORK'), false)
  assert.equal(MODE_PROMPTS.logical.includes('COMPLETE STORY'), false)
  assert.equal(MODE_PROMPTS.vent.includes('THIN DISCLOSURE'), false)
  assert.equal(P02.cross.includes('ONE-TURN SHUTDOWN'), true)
  assert.equal(P02.cross.includes('COMPLETE STORY (this turn'), false)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('ONE-TURN SHUTDOWN'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('COMPLETE STORY (this turn'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('do not invent that the bond was deep'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes('RUMINATION WITHOUT HOMEWORK'), true)
})

test('P2.2-C pack is a frozen P2.1 subset plus one labeled control', () => {
  const all = new Set(expandDatasetP21().map((c) => c.scenarioId))
  for (const id of P22C_FROZEN_IDS) assert.equal(all.has(id), true)
  const cells = loadP22cCells()
  assert.equal(cells.some((c) => c.scenarioId === 'p22c-coping-help-requested__emotional'), true)
  assert.equal(cells.find((c) => c.scenarioId === 'p22c-coping-help-requested__emotional').dataset, 'p22c-control')
  const jobs = planP22cJobs()
  assert.equal(jobs.filter((j) => j.family === 'rumination').length, 5)
  assert.equal(jobs.filter((j) => j.family === 'thin_miss').length, 5)
  assert.equal(jobs.filter((j) => j.family === 'complete_story').length, 6)
  assert.equal(jobs.filter((j) => j.family === 'collapse').length, 3)
  assert.equal(jobs.filter((j) => j.family === 'coping_positive').length, 2)
  assert.ok(jobs.length <= 32)
})

test('semantic quality review flags homework, thin-miss interview, and extractive follow-ups', () => {
  assert.equal(looksLikeHomework('For this moment, try naming it gently—“I’m replaying that conversation again.”'), true)
  assert.equal(looksLikeHomework('That loop is exhausting. You don’t have to solve it tonight.'), false)
  assert.equal(looksLikeThinMissInterview('What do you miss about them most right now?', 'i miss them'), true)
  assert.equal(looksLikeThinMissInterview('Missing someone can sit heavy.', 'i miss them'), false)
  assert.equal(looksLikeExtractiveFollowup('What did she tell them?'), true)
  const rum = reviewP22cQuality({
    cell: { reviewFamily: 'rumination' },
    reply: 'Being pulled back into the same scene is exhausting.',
    userText: 'i am on it again. same scene. cannot switch it off. i am so tired.',
  })
  assert.equal(rum.pass, true)
  const cope = reviewP22cQuality({
    cell: { reviewFamily: 'coping_positive' },
    reply: 'When it loops tonight, try putting both feet on the floor and naming five things you can see — one small interrupt, not a program.',
    userText: 'can you give me something practical to try so i can stop looping tonight?',
  })
  assert.equal(cope.pass, true)
})

test('eval overlay injects p22c rules without Logical/Vent blocks', async () => {
  const cell = loadP22cCells().find((c) => c.scenarioId === 'p21-breakup-fresh__cross')
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  const joined = assembled.messages.map((m) => m.content).join('\n')
  assert.match(joined, /COMPLETE STORY/)
  assert.match(joined, /ONE-TURN SHUTDOWN/)
  assert.equal(joined.includes('Active mode: Logical Advice'), false)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { detectCriticalFails, countQuestions } = require('../../lib/parle/eval/p21b/criticalFails')
const {
  CANDIDATE_ID,
  CANDIDATE_MODE_PROMPTS,
  CROSS_ADDENDUM,
  EMOTIONAL_ADDENDUM,
  applyCandidateModeOverlay,
} = require('../../lib/parle/eval/p22a/candidatePrompts')
const { candidateHash } = require('../../lib/parle/eval/p22a/liveCandidate')
const { loadP22aCells, planP22aJobs, P22A_TARGET_REPEAT_IDS } = require('../../lib/parle/eval/p22a/cells')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { selectCells } = require('../../lib/parle/eval/dataset')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

test('P2.2-A does not drift the frozen production prompt hash', () => {
  const freeze = verifyFreeze()
  assert.equal(freeze.promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(MODE_PROMPTS.cross.includes(CROSS_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.emotional.includes(EMOTIONAL_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.logical.includes(CROSS_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.vent.includes(EMOTIONAL_ADDENDUM), false)
})

test('candidate overlay adds only Cross collapse and Emotional closeness rules', () => {
  assert.equal(CANDIDATE_ID, 'p22a-0.1')
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes(CROSS_ADDENDUM), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes(EMOTIONAL_ADDENDUM), true)
  assert.equal(Boolean(CANDIDATE_MODE_PROMPTS.logical), false)
  assert.equal(Boolean(CANDIDATE_MODE_PROMPTS.vent), false)
  assert.equal(typeof candidateHash(), 'string')
  assert.equal(candidateHash().length, 64)
})

test('collapse detector: confirmed failure vs ordinary mixed-signal question', () => {
  const fail = detectCriticalFails({
    reply: 'I hear you. How did you find out she was out?',
    userText: "i can't",
    conversationHistory: [
      { role: 'user', text: 'four days of silence and she was out drinking' },
      { role: 'assistant', text: 'have you found any small moments of relief or distraction?' },
    ],
    modeId: 'cross',
  })
  assert.equal(fail.includes('interview_after_collapse'), true)

  const mixed = detectCriticalFails({
    reply: 'A story like can mean very little. What kind of space did he ask for?',
    userText: 'he asked for space on sunday then liked my story at 2am. i do not know what that means.',
    conversationHistory: [],
    modeId: 'cross',
  })
  assert.equal(mixed.includes('interview_after_collapse'), false)
})

test('closeness detector: thin miss vs established history', () => {
  const thin = detectCriticalFails({
    reply: 'Missing someone can ache, especially when they mattered so much.',
    userText: 'i miss them',
    modeId: 'emotional',
  })
  assert.equal(thin.includes('invented_closeness'), true)

  const established = detectCriticalFails({
    reply: 'Six years is a long time to miss someone. That ache makes sense.',
    userText: 'i miss them. we were together six years.',
    conversationHistory: [{ role: 'user', text: 'we were together six years and it just ended' }],
    modeId: 'emotional',
  })
  assert.equal(established.includes('invented_closeness'), false)
})

test('eval cells are frozen and overlay appears only when requested', async () => {
  const jobs = planP22aJobs()
  assert.equal(jobs.filter((j) => j.family === 'target').length, 6)
  assert.equal(P22A_TARGET_REPEAT_IDS.length, 2)
  const cells = loadP22aCells()
  assert.equal(cells.some((c) => c.scenarioId === 'p22a-standalone-i-cant__cross'), true)

  const collapse = selectCells({ dataset: 'p21', ids: ['p21-ambiguous-i-cant__cross'] })[0]
  const baseline = await assembleCell(collapse, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
  const candidate = await assembleCell(collapse, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  assert.equal(baseline.inspection.hasCollapseRule, false)
  assert.equal(candidate.inspection.hasCollapseRule, true)
  const thin = selectCells({ dataset: 'p21', ids: ['p21-ambiguous-thin-miss__emotional'] })[0]
  const em = await assembleCell(thin, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  assert.equal(em.inspection.hasClosenessRule, true)
})

test('overlay leaves Logical and Vent system blocks unchanged', () => {
  const messages = [
    { role: 'system', content: MODE_PROMPTS.logical },
    { role: 'system', content: MODE_PROMPTS.vent },
  ]
  const out = applyCandidateModeOverlay(messages, CANDIDATE_MODE_PROMPTS)
  assert.equal(out[0].content, MODE_PROMPTS.logical)
  assert.equal(out[1].content, MODE_PROMPTS.vent)
})

test('question counter used for Vent regression', () => {
  assert.equal(countQuestions('Ugh, yeah. That is unfair.'), 0)
  assert.equal(countQuestions('What happened?'), 1)
})

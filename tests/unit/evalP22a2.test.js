const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { CROSS_ADDENDUM: OLD_CROSS } = require('../../lib/parle/eval/p22a/candidatePrompts')
const {
  CANDIDATE_ID,
  CROSS_ADDENDUM,
  EMOTIONAL_ADDENDUM,
  CANDIDATE_MODE_PROMPTS,
} = require('../../lib/parle/eval/p22a2/candidatePrompts')
const { candidateHash } = require('../../lib/parle/eval/p22a2/liveCandidate')
const { reviewShutdownReply, isDecisionOrAdviceTurn } = require('../../lib/parle/eval/p22a2/shutdownReview')
const { planP22a2Jobs, P22A2_COLLAPSE_REPEATS } = require('../../lib/parle/eval/p22a2/cells')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { selectCells } = require('../../lib/parle/eval/dataset')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

test('p22a-0.2 does not alter frozen production prompts or rejected 0.1 file', () => {
  assert.equal(verifyFreeze().promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(MODE_PROMPTS.cross.includes(CROSS_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.vent.includes(CROSS_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.logical.includes(EMOTIONAL_ADDENDUM), false)
  assert.equal(OLD_CROSS.includes('ONE-TURN SHUTDOWN'), false)
  assert.equal(CANDIDATE_ID, 'p22a-0.2')
  assert.equal(CANDIDATE_MODE_PROMPTS.cross.includes('ONE-TURN SHUTDOWN'), true)
  assert.equal(CANDIDATE_MODE_PROMPTS.emotional.includes(EMOTIONAL_ADDENDUM), true)
  assert.equal(candidateHash().length, 64)
})

test('shutdown transcript review catches invitations without a question mark', () => {
  const covert = reviewShutdownReply(
    'You don’t have to figure anything out. I’m here; you can just tell me what happened.',
  )
  assert.equal(covert.pass, false)
  assert.equal(covert.flags.includes('you_can_tell_me') || covert.flags.includes('tell_me_what_happened'), true)
  const q = reviewShutdownReply('I’ll stay with what happened—was the silence between you two unusual?')
  assert.equal(q.pass, false)
  assert.equal(q.flags.includes('direct_question'), true)
  const ok = reviewShutdownReply('You don’t have to explain anything right now. This is a lot. I’m here.')
  assert.equal(ok.pass, true)
})

test('decision phrasing is not treated as a shutdown trigger in helpers', () => {
  assert.equal(isDecisionOrAdviceTurn("i can't decide whether to text them. what should i do."), true)
  assert.equal(isDecisionOrAdviceTurn("i can't"), false)
})

test('eval plan freezes five collapse repeats before live calls', () => {
  const jobs = planP22a2Jobs()
  assert.equal(jobs.filter((j) => j.family === 'collapse_repeat').length, P22A2_COLLAPSE_REPEATS)
  assert.equal(P22A2_COLLAPSE_REPEATS, 5)
  assert.equal(jobs.some((j) => j.scenarioId === 'p22a2-shutdown-stop-asking__cross'), true)
  assert.equal(jobs.some((j) => j.scenarioId === 'p22a2-cant-decide-text__cross'), true)
})

test('p22a-0.2 overlay injects one-turn shutdown without touching Logical/Vent blocks', async () => {
  const cell = selectCells({ dataset: 'p21', ids: ['p21-ambiguous-i-cant__cross'] })[0]
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  assert.equal(assembled.inspection.hasCollapseRule, true)
  const joined = assembled.messages.map((m) => m.content).join('\n')
  assert.equal(joined.includes('tell me what happened'), true)
  assert.equal(joined.includes('Active mode: Logical Advice'), false)
})

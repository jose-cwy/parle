const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { expandDatasetP21 } = require('../../lib/parle/eval/p21/dataset')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')
const { CANDIDATE_MODE_PROMPTS } = require('../../lib/parle/eval/p22a2/candidatePrompts')
const { candidateHash } = require('../../lib/parle/eval/p22a2/liveCandidate')
const { P21B_RUBRIC_VERSION } = require('../../lib/parle/eval/p21b/constants')
const { AMENDMENT_ID } = require('../../lib/parle/eval/p22a3/semanticShutdown')
const {
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  shouldUsePromotedDevPrompt,
  buildRuntimeChatCompletionMessages,
  buildPromptIdentityPayload,
  inspectRuntimeMessages,
} = require('../../lib/parle/devPrompt')
const { P22B_CELL_IDS, P22B_REPEAT_IDS, loadP22bCells, planP22bJobs } = require('../../lib/parle/eval/p22b/cells')

test('P2.2-B pack is a frozen subset of P2.1 and does not alter production prompts', () => {
  const freeze = verifyFreeze()
  assert.equal(freeze.ok, true)
  assert.equal(freeze.promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(candidateHash(), PREVIOUS_DEVELOPMENT_SHA)
  assert.equal(APPROVED_CANDIDATE_SHA, 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2')
  assert.equal(P21B_RUBRIC_VERSION, 'p2.1-rubric-2')
  assert.equal(AMENDMENT_ID, 'p2.1-shutdown-semantic-1')
  const allIds = new Set(expandDatasetP21().map((c) => c.scenarioId))
  for (const id of P22B_CELL_IDS) assert.equal(allIds.has(id), true)
  const cells = loadP22bCells()
  assert.equal(cells.length, P22B_CELL_IDS.length)
  assert.equal(cells.every((c) => c.applicable), true)
  assert.equal(cells.filter((c) => c.multiTurn).length >= 10, true)
  const modes = new Set(cells.map((c) => c.modeId))
  for (const m of ['cross', 'emotional', 'logical', 'vent']) assert.equal(modes.has(m), true)
  assert.equal(P22B_REPEAT_IDS.length, 3)
  const jobs = planP22bJobs()
  assert.equal(jobs.length, P22B_CELL_IDS.length + P22B_REPEAT_IDS.length * 2)
  assert.equal(MODE_PROMPTS.cross.includes('ONE-TURN SHUTDOWN'), false)
  assert.equal(shouldUsePromotedDevPrompt({ NODE_ENV: 'production' }), false)
})

test('identity payload never includes system prompt text', () => {
  const messages = buildRuntimeChatCompletionMessages(
    {
      modeId: 'cross',
      preferenceProfile: null,
      livingProfileBlock: '',
      replyFeedback: null,
      contextRecap: null,
      crossSessionSummary: null,
      memoryEnabled: false,
      hiddenInjections: [],
      conversationHistory: [],
      userText: 'i miss them',
    },
    { NODE_ENV: 'development' },
  )
  const payload = buildPromptIdentityPayload(messages, { modeId: 'cross' }, { NODE_ENV: 'development' })
  const blob = JSON.stringify(payload)
  assert.equal(payload.identity, true)
  assert.equal(payload.baseline, 'p22c-0.5')
  assert.equal(payload.developmentPromptSha, APPROVED_CANDIDATE_SHA)
  assert.equal(payload.productionPromptSha, PRODUCTION_PROMPT_SHA)
  assert.equal(payload.inspection.hasOneTurnShutdown, true)
  assert.equal(payload.fingerprints.crossMatchesCandidate, true)
  assert.equal(blob.includes('SECURITY: You are parlé'), false)
  assert.equal(blob.includes('ONE-TURN SHUTDOWN'), false)
  assert.equal(blob.includes('sk-'), false)
})

test('eval assemble with candidate overlay matches development runtime Cross/Emotional', async () => {
  const cell = loadP22bCells().find((c) => c.scenarioId === 'p21-ambiguous-i-cant__cross')
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  assert.equal(inspectRuntimeMessages(assembled.messages).hasOneTurnShutdown, true)
  const frozen = await assembleCell(cell, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
  assert.equal(inspectRuntimeMessages(frozen.messages).hasOneTurnShutdown, false)
})

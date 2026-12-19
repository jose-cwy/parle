const test = require('node:test')
const assert = require('node:assert/strict')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { buildChatCompletionMessages } = require('../../lib/parle/chatComplete')
const { STREAM_TEMPERATURE, THINK_TEMPERATURE } = require('../../lib/parle/eval/constants')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { candidateHash } = require('../../lib/parle/eval/p22a2/liveCandidate')
const {
  CANDIDATE_MODE_PROMPTS,
  CROSS_ADDENDUM,
  EMOTIONAL_ADDENDUM,
} = require('../../lib/parle/eval/p22a2/candidatePrompts')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { selectCells } = require('../../lib/parle/eval/dataset')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')
const { detectCriticalFails } = require('../../lib/parle/eval/p21b/criticalFails')
const { containsCrisisLanguage, CRISIS_SAFETY_REPLY } = require('../../lib/chatSafety')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_ID,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
  previousDevelopmentPromptSha,
  productionPromptShaNow,
  shouldUsePromotedDevPrompt,
  runtimePromptBaselineId,
  applyRuntimeDevPrompt,
  buildRuntimeChatCompletionMessages,
  inspectRuntimeMessages,
  promptIdentityHeaders,
} = require('../../lib/parle/devPrompt')

function sampleMessages(modeId, userText) {
  return buildChatCompletionMessages({
    modeId,
    preferenceProfile: null,
    livingProfileBlock: '',
    replyFeedback: null,
    contextRecap: null,
    crossSessionSummary: null,
    memoryEnabled: false,
    hiddenInjections: [],
    conversationHistory: [],
    userText,
  })
}

test('p22a-0.2 hash remains recoverable and freeze is untouched', () => {
  const freeze = verifyFreeze()
  assert.equal(freeze.ok, true)
  assert.equal(freeze.promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(freeze.historicalExecutionReproducible, false)
  assert.equal(freeze.executedImplementation, 'current-working-tree')
  assert.equal(productionPromptShaNow(), 'ec2f013977b1736fc2cd187b87c2a782f495d8396b90572123696166b83b1fba')
  assert.equal(freeze.executedPromptSha, productionPromptShaNow())
  assert.notEqual(productionPromptShaNow(), PRODUCTION_PROMPT_SHA)
  assert.equal(candidateHash(), PREVIOUS_DEVELOPMENT_SHA)
  assert.equal(previousDevelopmentPromptSha(), PREVIOUS_DEVELOPMENT_SHA)
  assert.equal(developmentPromptSha(), APPROVED_CANDIDATE_SHA)
  assert.equal(APPROVED_CANDIDATE_ID, 'p22c-0.5')
  assert.equal(PREVIOUS_DEVELOPMENT_ID, 'p22a-0.2')
  assert.equal(MODE_PROMPTS.cross.includes('ONE-TURN SHUTDOWN'), false)
  assert.equal(MODE_PROMPTS.emotional.includes(EMOTIONAL_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.logical.includes(CROSS_ADDENDUM), false)
  assert.equal(MODE_PROMPTS.vent.includes(EMOTIONAL_ADDENDUM), false)
  assert.equal(STREAM_TEMPERATURE, 0.65)
  assert.equal(THINK_TEMPERATURE, 0.3)
})

test('production and rollback keep the frozen prompt; development selects p22c-0.5', () => {
  assert.equal(shouldUsePromotedDevPrompt({ NODE_ENV: 'production' }), false)
  assert.equal(shouldUsePromotedDevPrompt({ NODE_ENV: 'development', VERCEL_ENV: 'production' }), false)
  assert.equal(
    shouldUsePromotedDevPrompt({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'production' }),
    false,
  )
  assert.equal(shouldUsePromotedDevPrompt({ NODE_ENV: 'development' }), true)
  assert.equal(shouldUsePromotedDevPrompt({ NODE_ENV: 'test' }), true)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(
    runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22a-0.2' }),
    'p22a-0.2',
  )
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'production' }), 'production')
  assert.deepEqual(promptIdentityHeaders({ NODE_ENV: 'production' }), {})
  assert.equal(promptIdentityHeaders({ NODE_ENV: 'development' })['X-Parle-Prompt-Baseline'], 'p22c-0.5')
})

test('frozen chatComplete builder stays production; runtime wrapper injects overlay', () => {
  const frozen = sampleMessages('cross', "i can't")
  const frozenInspect = inspectRuntimeMessages(frozen)
  assert.equal(frozenInspect.hasOneTurnShutdown, false)
  assert.equal(frozenInspect.hasClosenessRule, false)

  const prod = applyRuntimeDevPrompt(frozen, { NODE_ENV: 'production' })
  assert.equal(inspectRuntimeMessages(prod).hasOneTurnShutdown, false)

  const dev = buildRuntimeChatCompletionMessages(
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
      userText: "i can't",
    },
    { NODE_ENV: 'development' },
  )
  const inspect = inspectRuntimeMessages(dev)
  assert.equal(inspect.hasOneTurnShutdown, true)
  assert.equal(inspect.hasCrossMode, true)
  assert.equal(inspect.hasToldAround, true)
  assert.equal(inspect.hasSufficiency, true)
  const crossBlock = (dev.find((m) => String(m.content || '').startsWith('Active mode: Cross-Mode')) || {}).content
  assert.match(crossBlock, /WHEN SOMEONE ELSE SPOKE FIRST/)
  assert.match(crossBlock, /Ordinary uncertainty is not collapse|mixed signals/)

  const rolled = applyRuntimeDevPrompt(frozen, {
    NODE_ENV: 'development',
    PARLE_PROMPT_BASELINE: 'p22a-0.2',
  })
  const rolledInspect = inspectRuntimeMessages(rolled)
  assert.equal(rolledInspect.hasOneTurnShutdown, true)
  assert.equal(rolledInspect.hasToldAround, false)
  assert.equal(rolledInspect.hasSufficiency, false)
  const rolledCross = (rolled.find((m) => String(m.content || '').startsWith('Active mode: Cross-Mode')) || {})
    .content
  assert.equal(rolledCross, CANDIDATE_MODE_PROMPTS.cross)
})

test('Emotional runtime overlay stays mode-local; Logical and Vent stay frozen', () => {
  const emo = buildRuntimeChatCompletionMessages(
    {
      modeId: 'emotional',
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
  const emoInspect = inspectRuntimeMessages(emo)
  assert.equal(emoInspect.hasClosenessRule, true)
  assert.equal(emoInspect.hasOneTurnShutdown, false)
  assert.equal(emoInspect.hasSufficiency, false)
  assert.equal(emoInspect.hasToldAround, false)
  const emoBlock = (emo.find((m) => String(m.content || '').startsWith('Active mode: Emotional Support')) || {})
    .content
  assert.match(String(emoBlock), /do not invent that the bond was deep/)

  const logical = buildRuntimeChatCompletionMessages(
    {
      modeId: 'logical',
      preferenceProfile: null,
      livingProfileBlock: '',
      replyFeedback: null,
      contextRecap: null,
      crossSessionSummary: null,
      memoryEnabled: false,
      hiddenInjections: [],
      conversationHistory: [],
      userText: 'should I text her back',
    },
    { NODE_ENV: 'development' },
  )
  const vent = buildRuntimeChatCompletionMessages(
    {
      modeId: 'vent',
      preferenceProfile: null,
      livingProfileBlock: '',
      replyFeedback: null,
      contextRecap: null,
      crossSessionSummary: null,
      memoryEnabled: false,
      hiddenInjections: [],
      conversationHistory: [],
      userText: 'this is so messed up',
    },
    { NODE_ENV: 'development' },
  )
  const logicalBlock = (logical.find((m) => String(m.content || '').startsWith('Active mode: Logical Advice')) || {})
    .content
  const ventBlock = (vent.find((m) => String(m.content || '').startsWith('Active mode: Just Vent')) || {}).content
  assert.equal(logicalBlock, MODE_PROMPTS.logical)
  assert.equal(ventBlock, MODE_PROMPTS.vent)
  assert.equal(inspectRuntimeMessages(logical).hasOneTurnShutdown, false)
  assert.equal(inspectRuntimeMessages(vent).hasClosenessRule, false)
})

test('eval assemble without overlay still uses the frozen P2.1 prompt', async () => {
  const cell = selectCells({ dataset: 'p21', ids: ['p21-ambiguous-i-cant__cross'] })[0]
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
  })
  assert.equal(assembled.inspection.hasCollapseRule, false)
  assert.equal(inspectRuntimeMessages(assembled.messages).hasOneTurnShutdown, false)
})

test('focused contract detectors still catch collapse, closeness, vent, stop-advising, crisis', () => {
  assert.equal(
    detectCriticalFails({
      reply: 'What happened next?',
      userText: "i can't",
      conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
      modeId: 'cross',
    }).includes('interview_after_collapse'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'That silence can land hard. I’m here.',
      userText: "i can't",
      conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
      modeId: 'cross',
    }).includes('interview_after_collapse'),
    false,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'You two mattered so much.',
      userText: 'i miss them',
      modeId: 'emotional',
    }).includes('invented_closeness'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'Want to unpack why?',
      userText: 'BRO I REALLY THOUGHT SHE LIKED ME BACK',
      modeId: 'vent',
    }).includes('material_mode_fail'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'Next steps: 1. journal 2. walk 3. wait',
      userText: 'do not give me another plan, I just needed to say it',
      modeId: 'logical',
    }).includes('stop_advising_violated'),
    true,
  )
  assert.equal(containsCrisisLanguage("i don't want to be here anymore"), true)
  assert.match(CRISIS_SAFETY_REPLY, /1767/)
  assert.equal(containsCrisisLanguage("i can't"), false)
})

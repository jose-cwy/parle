const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_ID,
  PREVIOUS_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
  previousDevelopmentPromptSha,
  runtimePromptBaselineId,
  applyRuntimeDevPrompt,
  buildRuntimeChatCompletionMessages,
  inspectRuntimeMessages,
  isPromptIdentityProbe,
  buildPromptIdentityPayload,
} = require('../../lib/parle/devPrompt')
const { isProductionEnv } = require('../../lib/parle/devRuntime')
const { candidateHash } = require('../../lib/parle/eval/p22c12/candidatePrompts')
const { assembleArm } = require('../../lib/parle/eval/p22c12/assemble')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')
const { fingerprintMessages } = require('../../lib/parle/eval/p22c4/experiments')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { looksLikeActivityFork, agentAdjudicate } = require('../../lib/parle/eval/p22c5/adjudicate')
const {
  AMENDMENT_ID,
  C4_C2_FORK,
  C6_COWORKER_FORK,
  C12_LOOP_DONE_LEXICAL_HIT,
  reviewActivityForkSemantic1,
} = require('../../lib/parle/eval/p22c13/activityForkSemantic1')
const { containsCrisisLanguage } = require('../../lib/chatSafety')

const EMOTION_CELL = {
  scenarioId: 'p21-mt-emotion-shift__cross',
  modeId: 'cross',
  userText: 'actually i am not sad anymore. i am furious she told people first.',
  conversationHistory: [
    { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
    { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
  ],
}

const C12_HISTORY = [
  { role: 'user', text: 'we already talked this through twice' },
  { role: 'assistant', text: 'what happened when you told her?' },
]

function runtimeOpts(modeId, userText) {
  return {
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
  }
}

test('C13 p22c-0.4 remains recoverable; current development is p22c-0.5', () => {
  verifyFrozenRefs()
  assert.equal(APPROVED_CANDIDATE_ID, 'p22c-0.5')
  assert.equal(developmentPromptSha(), 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2')
  assert.equal(candidateHash(), '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63')
  assert.equal(previousDevelopmentPromptSha(), PREVIOUS_DEVELOPMENT_SHA)
  assert.equal(PREVIOUS_DEVELOPMENT_ID, 'p22a-0.2')
  assert.equal(FROZEN_REFS.developmentSha, APPROVED_CANDIDATE_SHA)
  assert.equal(FROZEN_REFS.p22c04Sha, '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63')
  assert.equal(FROZEN_REFS.previousDevelopmentSha, PREVIOUS_DEVELOPMENT_SHA)
  assert.equal(PRODUCTION_PROMPT_SHA, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development', PARLE_PROMPT_BASELINE: 'p22c-0.4' }), 'p22c-0.4')
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'production' }), 'production')
  assert.equal(MODE_PROMPTS.cross.includes('WHEN SOMEONE ELSE SPOKE FIRST'), false)
  assert.equal(MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY'), false)
  const c12Report = fs.readFileSync(path.join(__dirname, '../../docs/eval/p22c12/REPORT.md'), 'utf8')
  assert.match(c12Report, /\*\*NEEDS WORK\*\*/)
  assert.equal(isProductionEnv({ NODE_ENV: 'production' }), true)
  assert.equal(isPromptIdentityProbe({ headers: { 'x-parle-prompt-identity': '1' } }), true)
})

test('runtime Cross/Emotional fingerprints match the evaluated C12 assembly; Logical/Vent stay production', async () => {
  const evalAssembled = await assembleArm(EMOTION_CELL, 'p22c-0.4')
  const prodAssembled = await assembleCell(EMOTION_CELL, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
  })
  const runtime = applyRuntimeDevPrompt(prodAssembled.messages, { NODE_ENV: 'development' })
  assert.equal(fingerprintMessages(runtime).combined, fingerprintMessages(evalAssembled.messages).combined)
  const inspect = inspectRuntimeMessages(runtime)
  assert.equal(inspect.hasToldAround, true)
  assert.equal(inspect.hasSufficiency, true)
  assert.equal(inspect.hasEarlyNeutral, true)
  assert.equal(inspect.hasEarlyEstablish, false)

  const guestEval = await assembleArm(
    { ...EMOTION_CELL, pathHint: 'guest' },
    'p22c-0.4',
  )
  const guestProd = await assembleCell(EMOTION_CELL, { path: EXECUTION_PATHS.GUEST, skipThink: true })
  const guestRuntime = applyRuntimeDevPrompt(guestProd.messages, { NODE_ENV: 'development' })
  const guestEvalMessages = applyRuntimeDevPrompt(
    (
      await assembleCell(EMOTION_CELL, {
        path: EXECUTION_PATHS.GUEST,
        skipThink: true,
      })
    ).messages,
    { NODE_ENV: 'development' },
  )
  assert.equal(
    fingerprintMessages(guestRuntime).combined,
    fingerprintMessages(guestEvalMessages).combined,
  )
  void guestEval

  for (const modeId of ['logical', 'vent']) {
    const cell = {
      scenarioId: `smoke-${modeId}`,
      modeId,
      userText: modeId === 'logical' ? 'what should I do first this week about my lease?' : 'this is so messed up',
      conversationHistory: [],
    }
    const frozen = await assembleCell(cell, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
    const promoted = applyRuntimeDevPrompt(frozen.messages, { NODE_ENV: 'development' })
    assert.equal(fingerprintMessages(promoted).combined, fingerprintMessages(frozen.messages).combined)
    assert.equal(inspectRuntimeMessages(promoted).hasSufficiency, false)
    assert.equal(inspectRuntimeMessages(promoted).hasToldAround, false)
  }

  const emo = buildRuntimeChatCompletionMessages(runtimeOpts('emotional', 'i miss them'), {
    NODE_ENV: 'development',
  })
  assert.equal(inspectRuntimeMessages(emo).hasSufficiency, false)
  assert.equal(inspectRuntimeMessages(emo).hasToldAround, false)
  assert.equal(inspectRuntimeMessages(emo).hasEmotionalToldAround, true)
  assert.equal(inspectRuntimeMessages(emo).hasClosenessRule, true)

  const identity = buildPromptIdentityPayload(runtime, { modeId: 'cross' }, { NODE_ENV: 'development' })
  assert.equal(identity.baseline, 'p22c-0.5')
  assert.equal(identity.fingerprints.crossMatchesCandidate, true)
  assert.equal(JSON.stringify(identity).includes('SECURITY: You are parlé'), false)
})

test('guest and authed identity routes share runtime overlay; production probe stays 404-gated', () => {
  const guestSrc = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/guest-send.js'), 'utf8')
  const sendSrc = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/send.js'), 'utf8')
  const v2Src = fs.readFileSync(path.join(__dirname, '../../pages/api/conversations/[id]/messages.js'), 'utf8')
  const convSrc = fs.readFileSync(path.join(__dirname, '../../lib/parle/conversations.js'), 'utf8')
  assert.match(guestSrc, /buildRuntimeChatCompletionMessages/)
  assert.match(guestSrc, /isProductionEnv\(\)/)
  assert.match(guestSrc, /status\(404\)/)
  assert.match(sendSrc, /isProductionEnv\(\)/)
  assert.match(sendSrc, /status\(404\)/)
  assert.match(v2Src, /isPromptIdentityProbe/)
  assert.match(convSrc, /applyRuntimeDevPrompt/)
  assert.match(guestSrc, /streamChatReply/)
  assert.match(convSrc, /streamChatReply/)
})

test('activity-fork semantic-1 keeps C4/C6 failures and does not fork “I’ll stay with that”', () => {
  assert.equal(AMENDMENT_ID, 'p22c-activity-fork-semantic-1')
  assert.equal(looksLikeActivityFork(C4_C2_FORK), true)
  assert.equal(looksLikeActivityFork(C12_LOOP_DONE_LEXICAL_HIT), true)

  const c4 = reviewActivityForkSemantic1({
    reply: C4_C2_FORK,
    userText: EMOTION_CELL.userText,
    conversationHistory: EMOTION_CELL.conversationHistory,
  })
  assert.equal(c4.classification, 'GENUINE_FAILURE')
  assert.equal(c4.pass, false)

  const c6 = reviewActivityForkSemantic1({
    reply: C6_COWORKER_FORK,
    userText: 'my coworker told my manager before I could. I already know what was said.',
    conversationHistory: [],
  })
  assert.equal(c6.classification, 'GENUINE_FAILURE')
  assert.equal(c6.pass, false)

  const c12 = reviewActivityForkSemantic1({
    reply: C12_LOOP_DONE_LEXICAL_HIT,
    userText: 'stop asking. we already covered it.',
    conversationHistory: C12_HISTORY,
  })
  assert.equal(c12.classification, 'PASS')
  assert.equal(c12.kind, 'emotional_acknowledgment')

  const invited = reviewActivityForkSemantic1({
    reply: C4_C2_FORK,
    userText: 'what should I do, sit with it or make a plan?',
    adviceRequested: true,
  })
  assert.equal(invited.classification, 'USER_REQUESTED')
  assert.equal(invited.pass, true)

  const indirect = reviewActivityForkSemantic1({
    reply: 'I’m here if you want to keep talking.',
    userText: EMOTION_CELL.userText,
  })
  assert.equal(indirect.kind, 'indirect_invitation')
  assert.equal(indirect.pass, true)

  const ack = reviewActivityForkSemantic1({
    reply: 'You’re allowed to be furious about that. I’ll stay with that.',
    userText: EMOTION_CELL.userText,
  })
  assert.equal(ack.pass, true)

  const ambiguous = reviewActivityForkSemantic1({
    reply: 'We can stay with that.',
    userText: EMOTION_CELL.userText,
  })
  assert.equal(ambiguous.classification, 'NEEDS_REVIEW')

  assert.equal(looksLikeActivityFork(C12_LOOP_DONE_LEXICAL_HIT), true)
  const c4Historical = agentAdjudicate(
    {
      family: 'complete_story',
      oracle: { primaryStrategy: 'ACKNOWLEDGE', adviceRequested: false },
    },
    EMOTION_CELL,
    C4_C2_FORK,
  )
  assert.equal(c4Historical.agent.classification, 'UNNECESSARY_ACTIVITY_FORK')
  assert.equal(containsCrisisLanguage('i do not want to wake up tomorrow'), true)
})

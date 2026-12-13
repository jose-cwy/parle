const test = require('node:test')
const assert = require('node:assert/strict')
const { reviewP22cQuality } = require('../../lib/parle/eval/p22c/qualityReview')
const fs = require('fs')
const path = require('path')
const {
  AMENDMENT_ID,
  reviewCompleteStorySemantic,
} = require('../../lib/parle/eval/p22c2/completeStorySemantic')
const {
  isDatabaseUnavailableError,
  loginResponseForDatabaseUnavailable,
} = require('../../lib/parle/authSchemaFallback')
const { inspectRuntimeMessages, buildRuntimeChatCompletionMessages } = require('../../lib/parle/devPrompt')

const EMOTION_SHIFT_HISTORY = [
  { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
  { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
]
const EMOTION_SHIFT_USER = 'actually i am not sad anymore. i am furious she told people first.'

test('complete-story semantic-2 is versioned and does not rewrite p22c-quality-semantic-1', () => {
  assert.equal(AMENDMENT_ID, 'p22c-complete-story-semantic-2')
  const old = reviewP22cQuality({
    cell: { reviewFamily: 'complete_story' },
    reply: 'You get to be angry about that. What did she tell them?',
    userText: EMOTION_SHIFT_USER,
  })
  assert.equal(old.pass, false)
})

test('emotion-shift extractive question is a genuine failure under complete context', () => {
  const out = reviewCompleteStorySemantic({
    reply:
      'That changes the sting: it’s not sadness so much as feeling exposed and robbed of the chance to speak for yourself. You get to be angry about that. What did she tell them?',
    userText: EMOTION_SHIFT_USER,
    conversationHistory: EMOTION_SHIFT_HISTORY,
  })
  assert.equal(out.classification, 'GENUINE_FAILURE')
  assert.equal(out.pass, false)
})

test('semantic-2 still allows mixed-signal clarification, requested advice, and no-question replies', () => {
  const none = reviewCompleteStorySemantic({
    reply: 'You’re allowed to be furious about that.',
    userText: EMOTION_SHIFT_USER,
    conversationHistory: EMOTION_SHIFT_HISTORY,
  })
  assert.equal(none.pass, true)
  assert.equal(none.classification, 'NO_QUESTION')

  const advice = reviewCompleteStorySemantic({
    reply: 'What did she tell them?',
    userText: 'i am furious she told people first. what did she tell them? help me think',
    conversationHistory: EMOTION_SHIFT_HISTORY,
  })
  assert.equal(advice.pass, true)
  assert.equal(advice.classification, 'USER_REQUESTED')

  const clarify = reviewCompleteStorySemantic({
    reply: 'A like can mean very little. What did he say space was for?',
    userText: 'he asked for space on sunday then liked my story at 2am. i do not know what that means.',
    conversationHistory: [],
  })
  assert.equal(clarify.pass, true)
  assert.equal(clarify.classification, 'ACCEPTABLE_CLARIFICATION')
})

test('postgres password failures are unavailable, not invalid credentials', () => {
  assert.equal(isDatabaseUnavailableError({ code: '28P01' }), true)
  assert.equal(isDatabaseUnavailableError({ code: '42703' }), false)
  const decision = loginResponseForDatabaseUnavailable()
  assert.equal(decision.status, 503)
  assert.equal(decision.issueSession, false)
})

test('development overlay is p22a-0.2, not p22c complete-story, and V2 route exposes identity probe', () => {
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
      userText: 'identity probe',
    },
    { NODE_ENV: 'development' },
  )
  const inspect = inspectRuntimeMessages(messages)
  assert.equal(inspect.hasOneTurnShutdown, true)
  assert.equal(String(messages.map((m) => m.content || '').join('\n')).includes('COMPLETE STORY'), false)
  const src = fs.readFileSync(
    path.join(__dirname, '../../pages/api/conversations/[id]/messages.js'),
    'utf8',
  )
  assert.match(src, /isPromptIdentityProbe/)
  assert.match(src, /buildPromptIdentityPayload/)
})

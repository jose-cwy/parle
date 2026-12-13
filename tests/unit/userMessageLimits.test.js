const test = require('node:test')
const assert = require('node:assert/strict')
const { buildChatCompletionMessages } = require('../../lib/parle/chatComplete')
const { LIMITS } = require('../../lib/security/sanitize')
const { validateChatMessageInput } = require('../../lib/chatAbuse')

test('current user turn is not sliced to 1200', () => {
  const long = `I miss them. ${'and then '.repeat(200)}`
  assert.ok(long.length > 1200)
  const messages = buildChatCompletionMessages({
    modeId: 'cross',
    userText: long,
    conversationHistory: [{ role: 'user', text: 'x'.repeat(2000) }],
  })
  const user = messages[messages.length - 1]
  assert.equal(user.content, long.slice(0, LIMITS.chatMessage))
  assert.ok(user.content.length > 1200)
  const historyTurns = messages.filter((m) => m.role === 'user').slice(0, -1)
  assert.equal(historyTurns[0].content.length, LIMITS.historyTurn)
})

test('over-limit messages are rejected instead of truncated', () => {
  const result = validateChatMessageInput('a'.repeat(LIMITS.chatMessage + 1))
  assert.equal(result.ok, false)
  assert.equal(result.body.error, 'message_too_long')
  assert.equal(result.body.maxLength, LIMITS.chatMessage)
})

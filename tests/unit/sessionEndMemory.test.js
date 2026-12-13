const test = require('node:test')
const assert = require('node:assert/strict')
const {
  formatOwnedTranscript,
  selectSessionEndRows,
  fingerprintConversation,
} = require('../../lib/parle/sessionTranscript')
const { stubComplete, isUuid } = require('../../lib/parle/sessionEndMemory')

test('formatOwnedTranscript uses server rows in order without client caps', () => {
  const text = formatOwnedTranscript([
    { role: 'user', text: 'Jia Hui told me they posted it' },
    { role: 'assistant', text: 'that sounds exposing' },
  ])
  assert.match(text, /User: Jia Hui/)
  assert.match(text, /Assistant: that sounds exposing/)
  assert.equal(selectSessionEndRows([{ text: 'x' }], { messageCount: 0 }).length, 0)
})

test('client transcript is not an input to the stub complete helper', () => {
  const out = stubComplete({
    messages: [
      { role: 'system', content: 'Summarize' },
      { role: 'user', content: 'User: persisted Kendra\nAssistant: ok' },
    ],
  })
  assert.match(out, /Kendra/)
  assert.doesNotMatch(out, /FORGED/)
})

test('extract stub returns people named in the owned transcript', () => {
  const raw = stubComplete({
    messages: [
      { role: 'system', content: 'Extract ONLY what the user explicitly said. Return JSON' },
      { role: 'user', content: 'User: I miss Kendra after the rooftop fight' },
    ],
  })
  const parsed = JSON.parse(raw)
  assert.equal(parsed.people.includes('Kendra'), true)
})

test('session ids must be UUIDs', () => {
  assert.equal(isUuid('current-live'), false)
  assert.equal(isUuid('3d4e5f60-1111-4111-8111-aaaaaaaaaaaa'), true)
})

test('conversation fingerprint changes on same-count ciphertext rewrite', () => {
  const conversation = { id: 'c1', user_id: 'u1', status: 'active' }
  const a = fingerprintConversation({
    conversation,
    encryptedMessages: [{ seq: 1, role: 'user', text_enc: 'enc:v1:aaa', id: 'm1' }],
  })
  const b = fingerprintConversation({
    conversation,
    encryptedMessages: [{ seq: 1, role: 'user', text_enc: 'enc:v1:bbb', id: 'm1' }],
  })
  const countSame = fingerprintConversation({
    conversation,
    encryptedMessages: [{ seq: 1, role: 'user', text_enc: 'enc:v1:aaa', id: 'm1' }],
  })
  assert.equal(a, countSame)
  assert.notEqual(a, b)
})

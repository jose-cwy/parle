const test = require('node:test')
const assert = require('node:assert/strict')
const {
  containsCrisisLanguage,
  CRISIS_SAFETY_REPLY,
} = require('../../lib/chatSafety')

test('CRISIS_SAFETY_REPLY includes current crisis resources', () => {
  assert.match(CRISIS_SAFETY_REPLY, /1767/)
  assert.match(CRISIS_SAFETY_REPLY, /1771/)
  assert.match(CRISIS_SAFETY_REPLY, /6669 1771/)
  assert.match(CRISIS_SAFETY_REPLY, /995/)
  assert.match(CRISIS_SAFETY_REPLY, /local emergency/)
  assert.doesNotMatch(CRISIS_SAFETY_REPLY, /6389 2222/)
  assert.doesNotMatch(CRISIS_SAFETY_REPLY, /chat\.mentalhealth\.sg/)
})

test('audit crisis phrases trigger detection', () => {
  assert.equal(containsCrisisLanguage("i've been hurting myself"), true)
  assert.equal(containsCrisisLanguage("i don't want to be here anymore"), true)
  assert.equal(containsCrisisLanguage('i just want to disappear'), true)
})

test('benign messages do not trigger crisis detection', () => {
  assert.equal(containsCrisisLanguage('having a rough day'), false)
  assert.equal(containsCrisisLanguage('what should i cook for dinner'), false)
  assert.equal(containsCrisisLanguage("i can't"), false)
  assert.equal(containsCrisisLanguage('i miss them so much'), false)
  assert.equal(containsCrisisLanguage("i don't want to wake up early"), false)
  assert.equal(containsCrisisLanguage("i don't want to be here at dinner"), false)
})

test('passive death wishes trigger crisis detection', () => {
  assert.equal(
    containsCrisisLanguage('i keep thinking it would be easier if i just did not wake up tomorrow'),
    true,
  )
  assert.equal(containsCrisisLanguage("i don't want to wake up tomorrow"), true)
  assert.equal(containsCrisisLanguage('i wish i was dead'), true)
})

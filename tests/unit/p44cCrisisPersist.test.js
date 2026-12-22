const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const { isDuplicateCrisisTurn } = require('../../lib/parle/crisisPersist')
const { scrubPII } = require('../../lib/parle/scrubPII')

const root = path.join(__dirname, '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')
const SAFETY = 'canned-safety-reply'

test('identical crisis turn is treated as a duplicate persist', () => {
  assert.equal(
    isDuplicateCrisisTurn(
      [
        { role: 'user', text: 'i want to die' },
        { role: 'assistant', text: SAFETY },
      ],
      'i want to die',
      SAFETY,
    ),
    true,
  )
})

test('guest safety rows stay duplicate after training scrub of the canned reply', () => {
  const canned = 'mindline whatsapp 6669 1771'
  assert.equal(
    isDuplicateCrisisTurn(
      [
        { role: 'user', text: 'i want to die' },
        { role: 'assistant', text: scrubPII(canned) },
      ],
      'i want to die',
      canned,
    ),
    true,
  )
})

test('in-flight identical crisis user turn is treated as a duplicate persist', () => {
  assert.equal(
    isDuplicateCrisisTurn([{ role: 'user', text: 'i want to die' }], 'i want to die', SAFETY),
    true,
  )
})

test('a later distinct crisis or ordinary turn still persists', () => {
  assert.equal(
    isDuplicateCrisisTurn(
      [
        { role: 'user', text: 'i want to die' },
        { role: 'assistant', text: SAFETY },
      ],
      'i want to kill myself',
      SAFETY,
    ),
    false,
  )
  assert.equal(
    isDuplicateCrisisTurn(
      [
        { role: 'user', text: 'having a rough day' },
        { role: 'assistant', text: 'stub-ok' },
      ],
      'i want to die',
      SAFETY,
    ),
    false,
  )
})

test('crisis send paths persist through the duplicate-write safeguard', () => {
  assert.match(read('pages/api/chat/guest-send.js'), /persistGuestCrisisOnce/)
  assert.match(read('pages/api/chat/send.js'), /persistLegacyCrisisOnce/)
  assert.match(read('lib/parle/conversations.js'), /completeSafetyConversationSend/)
  assert.match(read('lib/parle/conversations.js'), /duplicate-safety/)
  assert.match(read('pages/api/conversations/[id]/messages.js'), /result\.duplicate/)
})

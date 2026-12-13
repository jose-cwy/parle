const test = require('node:test')
const assert = require('node:assert/strict')
const {
  planGuestConversationsImport,
  guestConversationImportKey,
  preserveImportedModeId,
  messagesPrefixMatch,
} = require('../../lib/parle/guestImport')
const { resolveSelectableModeId } = require('../../lib/parle/modes')
const {
  shouldAutoOfferImport,
  buildImportPayload,
  eligibleGuestConversations,
  markPrompt,
} = require('../../lib/parle/guestImportClient')

test('batch import plans separate conversations with original order and mode', () => {
  const plan = planGuestConversationsImport([
    {
      guestId: '11111111-1111-4111-8111-111111111111',
      title: 'Rain night',
      modeId: 'vent',
      messages: [
        { role: 'user', text: 'first', at: 10 },
        { role: 'assistant', text: 'here', at: 11 },
        { role: 'user', text: 'second', at: 12 },
      ],
    },
    {
      guestId: '22222222-2222-4222-8222-222222222222',
      modeId: 'talk',
      messages: [{ role: 'user', text: 'other thread', at: 20 }],
    },
    {
      guestId: 'not a key!!!',
      messages: [{ role: 'user', text: 'drop me', at: 1 }],
    },
  ], [
    {
      id: 'guest-1',
      text: 'saved line',
      source: 'excerpt',
      conversationId: '11111111-1111-4111-8111-111111111111',
      createdAt: '2024-01-01T00:00:00.000Z',
    },
  ])
  assert.equal(plan.conversations.length, 2)
  assert.equal(plan.conversations[0].title, 'Rain night')
  assert.equal(plan.conversations[0].modeId, 'vent')
  assert.deepEqual(plan.conversations[0].messages.map((row) => row.text), ['first', 'here', 'second'])
  assert.equal(plan.conversations[1].modeId, 'talk')
  assert.equal(plan.moments.length, 1)
  assert.equal(plan.moments[0].guestConversationId, '11111111-1111-4111-8111-111111111111')
})

test('historical and selectable modes are preserved; unknown falls back', () => {
  assert.equal(preserveImportedModeId('vent'), 'vent')
  assert.equal(preserveImportedModeId('talk'), 'talk')
  assert.equal(preserveImportedModeId('stop_contact'), 'stop_contact')
  assert.equal(preserveImportedModeId('listen'), 'emotional')
  assert.equal(preserveImportedModeId('nope'), 'cross')
})

test('resume maps retired modes to selectable modes without activating them', () => {
  assert.equal(resolveSelectableModeId('talk'), 'cross')
  assert.equal(resolveSelectableModeId('stop_contact'), 'logical')
})

test('incremental import only appends when existing messages are a prefix', () => {
  const existing = [
    { role: 'user', text: 'one' },
    { role: 'assistant', text: 'two' },
  ]
  assert.equal(messagesPrefixMatch(existing, [
    { role: 'user', text: 'one' },
    { role: 'assistant', text: 'two' },
    { role: 'user', text: 'three' },
  ]), true)
  assert.equal(messagesPrefixMatch(existing, [
    { role: 'user', text: 'other' },
    { role: 'assistant', text: 'two' },
    { role: 'user', text: 'three' },
  ]), false)
})

test('import keys are stable and reject junk ids', () => {
  const id = 'abc-123'
  assert.equal(guestConversationImportKey(id), guestConversationImportKey(id))
  assert.equal(guestConversationImportKey('bad id'), null)
})

test('auto-offer is skipped after decline and when everything is already imported', () => {
  const conversations = [{
    id: 'g1',
    messages: [{ role: 'user', text: 'hello', at: 1 }],
  }]
  assert.equal(eligibleGuestConversations(conversations).length, 1)
  const memory = {}
  const prev = global.window
  global.window = {
    localStorage: {
      getItem: (key) => memory[key] || null,
      setItem: (key, value) => { memory[key] = String(value) },
    },
  }
  try {
    assert.equal(shouldAutoOfferImport('user-a', conversations), true)
    markPrompt('user-a', { status: 'declined' })
    assert.equal(shouldAutoOfferImport('user-a', conversations), false)
    markPrompt('user-b', { status: 'imported', importedGuestIds: ['g1'] })
    assert.equal(shouldAutoOfferImport('user-b', conversations), false)
    assert.equal(shouldAutoOfferImport('user-b', [
      ...conversations,
      { id: 'g2', messages: [{ role: 'user', text: 'new', at: 2 }] },
    ]), true)
  } finally {
    global.window = prev
  }
})

test('payload requires explicit consent and never sends an owner id', () => {
  const payload = buildImportPayload({
    consent: true,
    conversations: [{
      id: 'g1',
      title: 'A',
      modeId: 'cross',
      messages: [{ role: 'user', text: 'hi', at: 1 }],
    }],
    moments: [],
  })
  assert.equal(payload.consent, true)
  assert.equal('userId' in payload, false)
  assert.equal(payload.conversations[0].guestId, 'g1')
  const refused = buildImportPayload({ consent: false, conversations: payload.conversations, moments: [] })
  assert.equal(refused.consent, false)
})

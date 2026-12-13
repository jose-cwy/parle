import test from 'node:test'
import assert from 'node:assert/strict'
import { applyGuestConversationDelete, countGuestMomentsForConversation, GUEST_KEY, saveMoment, loadGuestMoments, momentHasLiveConversation, resolveMomentSaveText } from '../../lib/parle/momentsStore.js'

function memoryStorage() {
  const data = {}
  global.window = {
    localStorage: {
      getItem: (key) => data[key] || null,
      setItem: (key, value) => {
        data[key] = String(value)
      },
    },
  }
  return data
}

test('guest delete can keep Moments without the conversation reference', () => {
  const data = memoryStorage()
  data[GUEST_KEY] = JSON.stringify([
    { id: '1', conversationId: 'c1', text: 'keep me', conversationAvailable: true },
    { id: '2', conversationId: 'c2', text: 'other', conversationAvailable: true },
  ])
  applyGuestConversationDelete('c1', true)
  const rows = JSON.parse(data[GUEST_KEY])
  assert.equal(rows[0].conversationId, null)
  assert.equal(rows[0].conversationAvailable, false)
  assert.equal(rows[1].conversationId, 'c2')
})

test('guest save stores the original text on this device', async () => {
  memoryStorage()
  const row = await saveMoment({ isAuthed: false, text: 'Keep this', conversationId: 'c1' })
  assert.equal(row.text, 'Keep this')
  assert.equal(loadGuestMoments()[0].text, 'Keep this')
  await assert.rejects(
    () => saveMoment({ isAuthed: false, text: '   ' }),
    /Nothing to save/,
  )
})

test('momentHasLiveConversation uses stored availability and known conversation ids', () => {
  const live = { conversationId: 'c1', conversationAvailable: true }
  const kept = { conversationId: null, conversationAvailable: false }
  assert.equal(momentHasLiveConversation(live, null), true)
  assert.equal(momentHasLiveConversation(kept, null), false)
  assert.equal(momentHasLiveConversation(live, new Set(['c1', 'c2'])), true)
  assert.equal(momentHasLiveConversation(live, new Set(['c9'])), false)
})

test('guest save does not create a duplicate of the same text', async () => {
  memoryStorage()
  const first = await saveMoment({ isAuthed: false, text: 'same line', conversationId: 'c1' })
  const second = await saveMoment({ isAuthed: false, text: 'same line', conversationId: 'c1' })
  assert.equal(second.id, first.id)
  assert.equal(loadGuestMoments().length, 1)
})

test('short or unrelated selections do not become excerpts', () => {
  const full = 'You can miss someone and still keep the boundary you already named.'
  assert.equal(resolveMomentSaveText(full, 'miss').source, 'response')
  assert.equal(resolveMomentSaveText(full, 'unrelated passage that is long enough....').source, 'response')
  const excerpt = resolveMomentSaveText(full, 'still keep the boundary you already named')
  assert.equal(excerpt.source, 'excerpt')
  assert.equal(excerpt.text, 'still keep the boundary you already named')
})

test('guest delete can remove associated Moments', () => {
  const data = memoryStorage()
  data[GUEST_KEY] = JSON.stringify([
    { id: '1', conversationId: 'c1', text: 'gone' },
    { id: '2', conversationId: 'c2', text: 'stay' },
  ])
  applyGuestConversationDelete('c1', false)
  const rows = JSON.parse(data[GUEST_KEY])
  assert.equal(rows.length, 1)
  assert.equal(rows[0].id, '2')
  assert.equal(countGuestMomentsForConversation('c1'), 0)
})

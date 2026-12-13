import test from 'node:test'
import assert from 'node:assert/strict'
import {
  pairExchanges,
  isLongText,
  shouldUseLongFocus,
  chapterHeading,
  buildChapters,
  groupSessionsByTime,
  PREFERENCE_ACTIONS,
  normalizeThread,
  selectableMessages,
  modeInteractionActions,
} from '../../lib/parle/canvasView.js'

test('pairExchanges keeps chronological user/assistant pairs', () => {
  const exchanges = pairExchanges([
    { role: 'user', text: 'a', at: 1 },
    { role: 'assistant', text: 'b', at: 2 },
    { role: 'user', text: 'c', at: 3 },
  ])
  assert.equal(exchanges.length, 2)
  assert.equal(exchanges[0].user.text, 'a')
  assert.equal(exchanges[0].assistant.text, 'b')
  assert.equal(exchanges[1].assistant, null)
})

test('long focus is based on original length not a summary', () => {
  const short = { user: { text: 'hi' }, assistant: { text: 'hello' } }
  const long = { user: { text: 'x'.repeat(600) }, assistant: { text: 'ok' } }
  assert.equal(shouldUseLongFocus(short), false)
  assert.equal(shouldUseLongFocus(long), true)
  assert.equal(isLongText('short'), false)
})

test('chapters use calendar labels rather than invented topics', () => {
  const heading = chapterHeading(Date.now())
  assert.equal(heading, 'Today')
  const chapters = buildChapters([
    { role: 'user', text: 'one', at: Date.now() },
    { role: 'assistant', text: 'two', at: Date.now() },
  ])
  assert.equal(chapters[0].heading, 'Today')
})

test('session groups stay chronological', () => {
  const groups = groupSessionsByTime([
    { id: '1', title: 'now', updatedAt: Date.now() },
    { id: '2', title: 'old', updatedAt: Date.now() - 10 * 86400000 },
  ])
  assert.equal(groups[0].id, 'today')
  assert.equal(groups[groups.length - 1].id, 'older')
})

test('vent mode prefers listen actions', () => {
  const actions = PREFERENCE_ACTIONS('vent')
  assert.equal(actions[0].id, 'listen')
})

test('cross mode keeps Comfort/Clarity behind preferences, not a floating rail', () => {
  const actions = PREFERENCE_ACTIONS('cross')
  assert.equal(actions[0].id, 'comfort')
  assert.equal(modeInteractionActions('cross').length, 0)
})

test('threads migrate message indexes to stable ids', () => {
  const messages = [
    { id: 'm1', role: 'user', text: 'one' },
    { id: 'm2', role: 'assistant', text: 'two' },
  ]
  const migrated = normalizeThread({ id: 't1', label: 'Us', messageIndex: 1 }, messages)
  assert.equal(migrated.name, 'Us')
  assert.deepEqual(migrated.messageIds, ['m2'])
  assert.equal(selectableMessages(messages).length, 2)
})

test('chapters include time and message count without topic titles', () => {
  const chapters = buildChapters([
    { id: 'a', role: 'user', text: 'one', at: Date.now() },
    { id: 'b', role: 'assistant', text: 'two', at: Date.now() },
  ])
  assert.equal(chapters[0].count, 2)
  assert.equal(chapters[0].startId, 'a')
  assert.ok(chapters[0].timeLabel)
})

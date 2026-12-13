const test = require('node:test')
const assert = require('node:assert/strict')
const {
  SELECTABLE_MODE_IDS,
  DEFAULT_MODE,
  getEntryModes,
  getModeById,
  getSelectableModeById,
  resolveSelectableModeId,
  sanitizeRequestedModeId,
  isSelectableModeId,
} = require('../../lib/parle/modes')
const { getModePrompt, normalizeModeId, MODE_PROMPTS } = require('../../lib/parle/prompts')

test('selector exposes exactly four current modes with Cross-Mode default', () => {
  assert.deepEqual(SELECTABLE_MODE_IDS, ['cross', 'emotional', 'logical', 'vent'])
  assert.equal(DEFAULT_MODE.id, 'cross')
  assert.equal(getEntryModes().length, 4)
  assert.equal(getEntryModes().some((mode) => mode.id === 'stop_contact'), false)
  assert.equal(getEntryModes().some((mode) => mode.id === 'talk'), false)
})

test('legacy Stop Contact and Just Talk stay readable but map to current active modes', () => {
  assert.equal(getModeById('stop_contact').id, 'stop_contact')
  assert.equal(getModeById('talk').id, 'talk')
  assert.equal(resolveSelectableModeId('stop_contact'), 'logical')
  assert.equal(resolveSelectableModeId('dont_text'), 'logical')
  assert.equal(resolveSelectableModeId('talk'), 'cross')
  assert.equal(getSelectableModeById('stop_contact').id, 'logical')
  assert.equal(getSelectableModeById('talk').id, 'cross')
  assert.equal(isSelectableModeId('stop_contact'), false)
  assert.equal(isSelectableModeId('logical'), true)
})

test('stale client mode ids cannot bypass selectable validation', () => {
  assert.equal(sanitizeRequestedModeId('stop_contact'), 'logical')
  assert.equal(sanitizeRequestedModeId('talk'), 'cross')
  assert.equal(sanitizeRequestedModeId('unknown-mode'), 'cross')
  assert.equal(sanitizeRequestedModeId('emotional'), 'emotional')
  assert.equal(normalizeModeId('stop_contact'), 'logical')
  assert.equal(normalizeModeId('talk'), 'cross')
  assert.match(getModePrompt('stop_contact'), /Logical Advice/)
  assert.match(getModePrompt('talk'), /Cross-Mode/)
  assert.doesNotMatch(getModePrompt('logical'), /Active mode: Stop Me From Reaching Out/)
  assert.match(MODE_PROMPTS.logical, /unsent message/)
  assert.match(MODE_PROMPTS.cross, /casual emotional conversation/)
})

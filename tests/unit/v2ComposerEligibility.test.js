const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

test('HavenChatV2 does not disable V2 send because legacy freeze is on', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../components/haven/HavenChatV2.js'), 'utf8')
  assert.match(src, /setV2WritesOn\(data\?\.writes === true\)/)
  assert.match(src, /generationReadOnly/)
  assert.match(src, /isAuthed && !v2WritesOn/)
  assert.doesNotMatch(src, /inputDisabled[^\n]*historySaveFrozen/)
  assert.match(src, /Your draft is still here/)
})

test('v2-status keeps freeze, writes, and generation read_only distinct', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../pages/api/chat/v2-status.js'), 'utf8')
  assert.match(src, /writableLegacy/)
  assert.match(src, /generationReadOnly/)
  assert.match(src, /publicGenerationSnapshot/)
  assert.match(src, /readLegacyWriteStatus/)
  assert.match(src, /readV2Rollout/)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')

test('HavenChatV2 never silently POSTs import-guest on login', () => {
  const source = fs.readFileSync(path.join(root, 'components', 'haven', 'HavenChatV2.js'), 'utf8')
  assert.equal(source.includes("'/api/chat/import-guest'"), false)
  assert.equal(source.includes('"/api/chat/import-guest"'), false)
  assert.match(source, /\/api\/chat\/import-guest-conversations/)
  assert.match(source, /consent: true/)
})

test('legacy HavenChat never silently POSTs import-guest on login', () => {
  const source = fs.readFileSync(path.join(root, 'components', 'haven', 'HavenChat.js'), 'utf8')
  assert.equal(source.includes('/api/chat/import-guest'), false)
})

test('login hydrates guest IndexedDB before clearing session UI keys', () => {
  const login = fs.readFileSync(path.join(root, 'pages', 'login.js'), 'utf8')
  const clear = fs.readFileSync(path.join(root, 'lib', 'parle', 'clearGuestChatState.js'), 'utf8')
  assert.match(login, /await clearGuestChatState\(\)/)
  assert.match(clear, /getDefaultGuestLocalStore\(\)\.hydrate\(\)/)
  assert.match(clear, /IndexedDB guest conversations are kept/)
})

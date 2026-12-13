const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { allowSyntheticFaults, isProductionEnv, allowBrowserTestHooks } = require('../../lib/parle/devRuntime')
const { resolveV2StreamFn } = require('../../lib/parle/v2TestStream')
const { isV2WriteFlagOn, isV2SurfaceEnabled } = require('../../lib/parle/v2Rollout')
const { SELECTABLE_MODES, resolveSelectableModeId } = require('../../lib/parle/modes')

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')
}

test('production runtime rejects synthetic fault injection', () => {
  assert.equal(isProductionEnv({ NODE_ENV: 'production' }), true)
  assert.equal(allowSyntheticFaults({ NODE_ENV: 'production', PARLE_SYNTHETIC_LOCAL: '1' }), false)
  assert.equal(allowSyntheticFaults({ NODE_ENV: 'development', PARLE_SYNTHETIC_LOCAL: '1' }), true)
  assert.equal(allowSyntheticFaults({ NODE_ENV: 'development' }), false)
})

test('provider stubs and daily skip never apply in production', () => {
  const req = { headers: { 'x-parle-v2-stub': 'ok' }, body: { testStub: 'fail' } }
  assert.equal(
    resolveV2StreamFn(req, { NODE_ENV: 'production', PARLE_V2_TEST_STUB: '1', PARLE_SYNTHETIC_LOCAL: '1' }),
    undefined,
  )
  assert.equal(isV2WriteFlagOn({}), false)
  assert.equal(isV2SurfaceEnabled({}), false)
})

test('/chat always mounts Canvas and does not import legacy HavenChat', () => {
  const chat = read('pages/chat.js')
  assert.match(chat, /HavenChatV2/)
  assert.doesNotMatch(chat, /from '\.\.\/components\/haven\/HavenChat'/)
  assert.doesNotMatch(chat, /<HavenChat \/>/)
})

test('browser test globals and failUserInsert are production-gated in source', () => {
  const v2 = read('components/haven/HavenChatV2.js')
  assert.match(v2, /process\.env\.NODE_ENV !== 'production'/)
  assert.match(v2, /__parleGuestLocalStore/)
  const conv = read('lib/parle/conversations.js')
  assert.match(conv, /allowSyntheticFaults\(\)/)
  const importSrc = read('lib/parle/guestImport.js')
  assert.match(importSrc, /allowSyntheticFaults/)
  const legacyImport = read('pages/api/chat/import-guest.js')
  assert.match(legacyImport, /use_consent_import/)
})

test('four selectable modes with retired IDs mapped', () => {
  assert.equal(SELECTABLE_MODES.length, 4)
  assert.deepEqual(
    SELECTABLE_MODES.map((mode) => mode.id).sort(),
    ['cross', 'emotional', 'logical', 'vent'].sort(),
  )
  assert.equal(resolveSelectableModeId('listen'), 'emotional')
  assert.equal(resolveSelectableModeId('dont_text'), 'logical')
  assert.equal(resolveSelectableModeId('talk'), 'cross')
})

test('client bundles must not receive DATABASE_URL via NEXT_PUBLIC', () => {
  const example = read('.env.example')
  assert.doesNotMatch(example, /NEXT_PUBLIC_DATABASE_URL/)
  const app = read('pages/_app.js')
  assert.doesNotMatch(app, /DATABASE_URL/)
  assert.equal(typeof allowBrowserTestHooks, 'function')
})

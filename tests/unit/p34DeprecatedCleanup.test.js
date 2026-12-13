const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')

function read(rel) {
  return fs.readFileSync(path.join(root, rel), 'utf8')
}

test('Canvas V2 and Journal no longer POST deprecated gamification progress', () => {
  const v2 = read('components/haven/HavenChatV2.js')
  const journal = read('components/haven/HavenJournal.js')
  const chatPage = read('pages/chat.js')
  assert.equal(v2.includes('/api/gamification/progress'), false)
  assert.equal(journal.includes('/api/gamification/progress'), false)
  assert.match(chatPage, /HavenChatV2/)
  assert.equal(chatPage.includes('HavenChat.js'), false)
  assert.equal(chatPage.includes("from '../components/haven/HavenChat'"), false)
})

test('legacy HavenChat remains unmounted and still contains leftover progress POSTs', () => {
  const legacy = read('components/haven/HavenChat.js')
  assert.match(legacy, /\/api\/gamification\/progress/)
})

test('Quotes UI no longer POSTs /api/quotes/read; the endpoint is deprecated', () => {
  const quotes = read('components/haven/HavenQuotes.js')
  const readApi = read('pages/api/quotes/read.js')
  assert.equal(quotes.includes('/api/quotes/read'), false)
  assert.equal(quotes.includes('/api/gamification/progress'), false)
  assert.match(readApi, /410/)
  assert.match(readApi, /DEPRECATED_QUOTES_READ/)
})

test('deprecated memory API source no longer upserts or clears user_memory', () => {
  const memory = read('pages/api/memory/index.js')
  assert.match(memory, /getUserMemory/)
  assert.doesNotMatch(memory, /upsertUserMemory|clearUserMemory/)
  assert.match(memory, /410/)
  assert.match(memory, /DEPRECATED_MEMORY_MUTATION/)
})

test('guest send does not depend on deprecated memory or gamification APIs', () => {
  const guest = read('pages/api/chat/guest-send.js')
  assert.equal(guest.includes('/api/gamification/progress'), false)
  assert.equal(guest.includes('user_memory'), false)
  assert.equal(guest.includes('/api/memory'), false)
})

test('gamification progress POST is gone; GET remains', () => {
  const progress = read('pages/api/gamification/progress.js')
  assert.match(progress, /DEPRECATED_GAMIFICATION_MUTATION/)
  assert.match(progress, /SELECT streaks/)
  assert.doesNotMatch(progress, /deltaChat/)
})

test('frozen conversational and safety identities are unchanged at P3.4', () => {
  const {
    INTEGRITY_MANIFEST_ID,
    EXPECTED_DEVELOPMENT_SHA,
    HISTORICAL_PRODUCTION_COMBINED,
    EXPECTED_MEMORY_PROCESSING_COMBINED,
    EXPECTED_CONVERSATIONAL_COMBINED,
    EXPECTED_SAFETY_COMBINED,
    assertActivatedIntegrity,
  } = require('../../lib/parle/eval/integrityManifest')
  const { FROZEN_COMPILER_SHA, assertFrozenCompiler } = require('../../lib/parle/conservativeMemory')
  const { FROZEN_CANDIDATE_SHA, assertFrozenCandidate } = require('../../lib/parle/conservativeExtract')
  assert.equal(INTEGRITY_MANIFEST_ID, 'p38-integrity-1')
  assert.equal(EXPECTED_DEVELOPMENT_SHA, 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2')
  assert.equal(HISTORICAL_PRODUCTION_COMBINED, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  assert.equal(EXPECTED_MEMORY_PROCESSING_COMBINED, '3d282fa498939ecfe29261bae79c9ac6aeaf4f90f4008116852920e37ed5e7e4')
  assert.equal(assertFrozenCandidate(), FROZEN_CANDIDATE_SHA)
  assert.equal(FROZEN_CANDIDATE_SHA, '58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d')
  assert.equal(assertFrozenCompiler(), FROZEN_COMPILER_SHA)
  assert.equal(FROZEN_COMPILER_SHA, 'ae9069e6bc1c7c4bfba30138daa2ce10c71abf92bb51f6b54924c2ac54b46545')
  const activated = assertActivatedIntegrity()
  assert.equal(activated.conversational, EXPECTED_CONVERSATIONAL_COMBINED)
  assert.equal(activated.safety, EXPECTED_SAFETY_COMBINED)
})

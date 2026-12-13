const test = require('node:test')
const assert = require('node:assert/strict')
const {
  CODES,
  createMemoryBackend,
  createGuestLocalStore,
  fingerprintDraft,
  guestStorageErrorMessage,
  LEGACY_DRAFT_KEY,
} = require('../../lib/parle/guestLocalStore')

function memorySession(map = new Map()) {
  return {
    getItem(key) {
      return map.has(key) ? map.get(key) : null
    },
    setItem(key, value) {
      map.set(key, String(value))
    },
    removeItem(key) {
      map.delete(key)
    },
  }
}

test('guest local store persists conversations and keeps order', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const first = await store.put({
    messages: [
      { role: 'user', text: 'one', at: 1 },
      { role: 'assistant', text: 'two', at: 2 },
    ],
    modeId: 'cross',
  })
  assert.equal(first.ok, true)
  const id = first.conversation.id
  const loaded = await store.get(id)
  assert.equal(loaded.messages.length, 2)
  assert.equal(loaded.messages[0].text, 'one')
  assert.equal(loaded.modeId, 'cross')
  const listed = await store.list()
  assert.equal(listed[0].id, id)
})

test('legacy sessionStorage draft migrates once without duplicates', async () => {
  const session = memorySession()
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'legacy hello', at: 10 }],
      chatModeId: 'vent',
      savedAt: 10,
    }),
  )
  const backend = createMemoryBackend()
  const store = createGuestLocalStore({ backend, sessionStorage: session })
  const first = await store.hydrate()
  assert.equal(first.ok, true)
  assert.equal(first.conversations.length, 1)
  assert.equal(first.conversations[0].modeId, 'vent')
  assert.equal(first.conversations[0].messages[0].text, 'legacy hello')
  const again = await store.hydrate()
  assert.equal(again.conversations.length, 1)
  assert.equal(first.legacyMigrationComplete, true)
  assert.equal(session.getItem(LEGACY_DRAFT_KEY), null)
})

test('invalid legacy draft is ignored', async () => {
  const session = memorySession()
  session.setItem(LEGACY_DRAFT_KEY, '{not-json')
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: session })
  const hydrated = await store.hydrate()
  assert.equal(hydrated.conversations.length, 0)
})

test('stale revision cannot overwrite newer conversation content', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const created = await store.put({
    messages: [{ role: 'user', text: 'a', at: 1 }],
  })
  const id = created.conversation.id
  const newer = await store.put(
    { id, messages: [{ role: 'user', text: 'a', at: 1 }, { role: 'assistant', text: 'b', at: 2 }] },
    { expectedRevision: created.revision },
  )
  assert.equal(newer.ok, true)
  const stale = await store.put(
    { id, messages: [{ role: 'user', text: 'stale overwrite', at: 1 }] },
    { expectedRevision: created.revision },
  )
  assert.equal(stale.ok, false)
  assert.equal(stale.code, CODES.STALE)
  const loaded = await store.get(id)
  assert.equal(loaded.messages.length, 2)
  assert.equal(loaded.messages[1].text, 'b')
})

test('quota errors surface instead of destroying the in-memory conversation', async () => {
  const backend = createMemoryBackend()
  backend.putConversation = async () => {
    const error = new Error('exceeded')
    error.name = 'QuotaExceededError'
    throw error
  }
  const store = createGuestLocalStore({ backend, sessionStorage: memorySession() })
  const result = await store.put({ messages: [{ role: 'user', text: 'keep me', at: 1 }] })
  assert.equal(result.ok, false)
  assert.equal(result.code, CODES.QUOTA)
  assert.match(guestStorageErrorMessage(result.code), /out of space/i)
})

test('delete and clear all remove only guest local rows', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const a = await store.put({ messages: [{ role: 'user', text: 'alpha', at: 1 }] })
  const b = await store.put({ messages: [{ role: 'user', text: 'beta', at: 2 }] })
  await store.remove(a.conversation.id)
  let listed = await store.list()
  assert.equal(listed.length, 1)
  assert.equal(listed[0].id, b.conversation.id)
  await store.clearAll()
  listed = await store.list()
  assert.equal(listed.length, 0)
})

test('long conversations are kept intact below the hard cap', async () => {
  const messages = []
  for (let i = 0; i < 400; i += 1) {
    messages.push({ role: i % 2 ? 'assistant' : 'user', text: `turn ${i}`, at: i })
  }
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const result = await store.put({ messages, modeId: 'emotional' })
  assert.equal(result.ok, true)
  assert.equal(result.conversation.messages.length, 400)
  assert.equal(result.conversation.messages[399].text, 'turn 399')
})

test('draft fingerprints stay stable for idempotent migration', () => {
  const draft = { messages: [{ role: 'user', text: 'hi', at: 1 }, { role: 'assistant', text: 'hey', at: 2 }] }
  assert.equal(fingerprintDraft(draft), fingerprintDraft(draft))
})

test('deleted conversation is not resurrected by leftover legacy draft', async () => {
  const session = memorySession()
  const backend = createMemoryBackend()
  const store = createGuestLocalStore({ backend, sessionStorage: session })
  const created = await store.put({
    messages: [{ role: 'user', text: 'doomed chat', at: 1 }],
    modeId: 'vent',
  })
  const id = created.conversation.id
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'doomed chat', at: 1 }],
      chatModeId: 'vent',
      savedAt: Date.now(),
    }),
  )
  await store.remove(id)
  const afterDelete = await store.hydrate()
  assert.equal(afterDelete.conversations.length, 0)
  const again = await store.hydrate()
  assert.equal(again.conversations.length, 0)
  assert.equal(session.getItem(LEGACY_DRAFT_KEY), null)
})

test('clear-all tombstones legacy sessionStorage so reload cannot restore', async () => {
  const session = memorySession()
  const backend = createMemoryBackend()
  const store = createGuestLocalStore({ backend, sessionStorage: session })
  await store.put({ messages: [{ role: 'user', text: 'wipe me', at: 1 }] })
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'wipe me', at: 1 }],
      chatModeId: 'cross',
      savedAt: Date.now(),
    }),
  )
  await store.clearAll()
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'wipe me', at: 1 }],
      chatModeId: 'cross',
      savedAt: Date.now(),
    }),
  )
  const hydrated = await store.hydrate()
  assert.equal(hydrated.conversations.length, 0)
  assert.equal(hydrated.tombstoneAll, true)
  assert.equal(session.getItem(LEGACY_DRAFT_KEY), null)
})

test('successful put does not dual-write legacy sessionStorage', async () => {
  const session = memorySession()
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: session })
  await store.put({ messages: [{ role: 'user', text: 'authoritative idb', at: 1 }] })
  assert.equal(session.getItem(LEGACY_DRAFT_KEY), null)
})

test('failed migration retains the legacy source draft', async () => {
  const session = memorySession()
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'keep until verified', at: 1 }],
      chatModeId: 'talk',
      savedAt: 5,
    }),
  )
  const backend = createMemoryBackend()
  backend.putConversation = async () => {
    throw new Error('migration_write_failed')
  }
  const store = createGuestLocalStore({ backend, sessionStorage: session })
  const hydrated = await store.hydrate()
  assert.equal(hydrated.conversations.length, 0)
  assert.equal(hydrated.legacyMigrationComplete, false)
  assert.equal(Boolean(session.getItem(LEGACY_DRAFT_KEY)), true)
})

test('newer IndexedDB content wins over older leftover legacy draft', async () => {
  const session = memorySession()
  const backend = createMemoryBackend()
  const store = createGuestLocalStore({ backend, sessionStorage: session })
  await store.put({
    messages: [
      { role: 'user', text: 'idb newer', at: 100 },
      { role: 'assistant', text: 'kept', at: 101 },
    ],
  })
  session.setItem(
    LEGACY_DRAFT_KEY,
    JSON.stringify({
      messages: [{ role: 'user', text: 'old leftover', at: 1 }],
      chatModeId: 'talk',
      savedAt: 1,
    }),
  )
  const hydrated = await store.hydrate()
  assert.equal(hydrated.conversations.length, 1)
  assert.equal(hydrated.conversations[0].messages[0].text, 'idb newer')
  assert.equal(session.getItem(LEGACY_DRAFT_KEY), null)
})

test('IndexedDB-unavailable memory fallback is not reported as durable', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const hydrated = await store.hydrate()
  assert.equal(hydrated.durable, false)
  assert.equal(hydrated.mode, 'memory')
})

test('hydrate drops abandoned empty New Chat rows', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  await store.create({ title: 'New Chat', messages: [] })
  await store.put({
    messages: [{ role: 'user', text: 'keep me', at: 1 }],
  })
  const hydrated = await store.hydrate()
  assert.equal(hydrated.conversations.length, 1)
  assert.equal(hydrated.conversations[0].messages[0].text, 'keep me')
})

test('simultaneous stale writes do not duplicate or clobber the winner', async () => {
  const store = createGuestLocalStore({ backend: createMemoryBackend(), sessionStorage: memorySession() })
  const created = await store.put({ messages: [{ role: 'user', text: 'base', at: 1 }] })
  const id = created.conversation.id
  const revision = created.revision
  const [a, b] = await Promise.all([
    store.put(
      { id, messages: [{ role: 'user', text: 'base', at: 1 }, { role: 'user', text: 'tab-a', at: 2 }] },
      { expectedRevision: revision },
    ),
    store.put(
      { id, messages: [{ role: 'user', text: 'base', at: 1 }, { role: 'user', text: 'tab-b', at: 2 }] },
      { expectedRevision: revision },
    ),
  ])
  const winner = a.ok ? a : b
  const loser = a.ok ? b : a
  assert.equal(winner.ok, true)
  assert.equal(loser.ok, false)
  assert.equal(loser.code, CODES.STALE)
  const loaded = await store.get(id)
  const texts = loaded.messages.map((row) => row.text)
  assert.equal(texts.filter((text) => text === 'tab-a' || text === 'tab-b').length, 1)
  assert.equal(loaded.messages.length, 2)
})

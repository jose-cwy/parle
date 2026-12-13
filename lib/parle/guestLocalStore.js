/**
 * Device-local guest conversations (IndexedDB).
 * Not uploaded, not shared across browser profiles, not a permanence guarantee.
 */
const DB_NAME = 'parle-guest'
const DB_VERSION = 1
const CONV_STORE = 'conversations'
const META_STORE = 'meta'
const META_ID = 'state'
const CHANNEL_NAME = 'parle.guest.local.v1'
const LEGACY_DRAFT_KEY = 'parle.chat.guestDraft.v1'
const MIGRATION_KEY = 'parle.guest.local.migrated.v1'
const MAX_MESSAGES = 2000
const MAX_CONVERSATIONS = 40

const CODES = {
  OK: 'ok',
  STALE: 'stale',
  QUOTA: 'quota',
  UNAVAILABLE: 'unavailable',
  INVALID: 'invalid',
  TOO_LARGE: 'too_large',
}

function now() {
  return Date.now()
}

function createId() {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID()
  }
  return `guest-${now()}-${Math.random().toString(36).slice(2, 10)}`
}

function sanitizeMessages(messages) {
  if (!Array.isArray(messages)) return []
  return messages
    .filter((m) => m && (m.role === 'user' || m.role === 'assistant' || m.role === 'system'))
    .map((m) => ({
      id: m.id || undefined,
      role: m.role,
      text: String(m.text || ''),
      at: typeof m.at === 'number' ? m.at : now(),
      ...(m.ephemeral ? { ephemeral: true } : {}),
      ...(m.modeId ? { modeId: m.modeId } : {}),
      ...(m.origin ? { origin: m.origin } : {}),
    }))
}

function hasUserText(messages) {
  return sanitizeMessages(messages).some((m) => m.role === 'user' && String(m.text || '').trim())
}

function fingerprintDraft(draft) {
  if (!draft || !Array.isArray(draft.messages)) return ''
  const msgs = sanitizeMessages(draft.messages)
  const first = msgs[0]
  const last = msgs[msgs.length - 1]
  return [msgs.length, first?.role, String(first?.text || '').length, last?.role, String(last?.text || '').length].join(':')
}

function normalizeConversation(row, fallbackId) {
  if (!row || typeof row !== 'object') return null
  const id = String(row.id || fallbackId || '').trim()
  if (!id) return null
  const messages = sanitizeMessages(row.messages)
  return {
    id,
    title: String(row.title || '').trim().slice(0, 80) || 'New Chat',
    modeId: row.modeId || null,
    pendingModeId: row.pendingModeId || null,
    messages,
    canvasView: row.canvasView === 'focus' ? 'focus' : 'chat',
    createdAt: typeof row.createdAt === 'number' ? row.createdAt : now(),
    updatedAt: typeof row.updatedAt === 'number' ? row.updatedAt : now(),
    revision: Number(row.revision) > 0 ? Number(row.revision) : 1,
  }
}

function guestStorageErrorMessage(code) {
  if (code === CODES.QUOTA) {
    return 'This browser is out of space for guest chats. Your current messages are still on screen. Delete a conversation or free site data, then try again.'
  }
  if (code === CODES.TOO_LARGE) {
    return 'This conversation is too large to store on this device. Your current messages are still on screen.'
  }
  if (code === CODES.UNAVAILABLE) {
    return 'Guest chats cannot be saved on this browser right now. They may disappear if you close the tab.'
  }
  if (code === CODES.STALE) {
    return 'This conversation was updated in another tab. Reloaded the stored copy so nothing is overwritten.'
  }
  return 'Guest chats could not be saved on this device.'
}

function createMemoryBackend() {
  const conversations = new Map()
  let meta = null
  return {
    mode: 'memory',
    async getConversation(id) {
      return conversations.get(String(id)) || null
    },
    async putConversation(row, { expectedRevision = null } = {}) {
      const existing = conversations.get(row.id)
      if (
        existing
        && expectedRevision != null
        && Number(existing.revision) !== Number(expectedRevision)
      ) {
        const error = new Error('stale')
        error.code = CODES.STALE
        error.existing = existing
        throw error
      }
      conversations.set(row.id, row)
    },
    async deleteConversation(id) {
      conversations.delete(String(id))
    },
    async listConversations() {
      return [...conversations.values()]
    },
    async getMeta() {
      return meta
    },
    async putMeta(row) {
      meta = row
    },
    async clearAll() {
      conversations.clear()
      meta = null
    },
  }
}

function requestToPromise(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function openIndexedDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('indexeddb_missing'))
  }
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION)
    request.onupgradeneeded = () => {
      const db = request.result
      if (!db.objectStoreNames.contains(CONV_STORE)) {
        db.createObjectStore(CONV_STORE, { keyPath: 'id' })
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'id' })
      }
    }
    request.onsuccess = () => resolve(request.result)
    request.onerror = () => reject(request.error)
  })
}

function createIndexedDbBackend(db) {
  function tx(storeName, mode) {
    return db.transaction(storeName, mode).objectStore(storeName)
  }
  return {
    mode: 'idb',
    async getConversation(id) {
      return requestToPromise(tx(CONV_STORE, 'readonly').get(String(id)))
    },
    async putConversation(row, { expectedRevision = null } = {}) {
      return new Promise((resolve, reject) => {
        const store = tx(CONV_STORE, 'readwrite')
        const getReq = store.get(row.id)
        getReq.onerror = () => reject(getReq.error)
        getReq.onsuccess = () => {
          const existing = getReq.result
          if (
            existing
            && expectedRevision != null
            && Number(existing.revision) !== Number(expectedRevision)
          ) {
            const error = new Error('stale')
            error.code = CODES.STALE
            error.existing = existing
            reject(error)
            return
          }
          const putReq = store.put(row)
          putReq.onsuccess = () => resolve()
          putReq.onerror = () => reject(putReq.error)
        }
      })
    },
    async deleteConversation(id) {
      await requestToPromise(tx(CONV_STORE, 'readwrite').delete(String(id)))
    },
    async listConversations() {
      return requestToPromise(tx(CONV_STORE, 'readonly').getAll())
    },
    async getMeta() {
      return requestToPromise(tx(META_STORE, 'readonly').get(META_ID))
    },
    async putMeta(row) {
      await requestToPromise(tx(META_STORE, 'readwrite').put({ ...row, id: META_ID }))
    },
    async clearAll() {
      await requestToPromise(tx(CONV_STORE, 'readwrite').clear())
      await requestToPromise(tx(META_STORE, 'readwrite').clear())
    },
  }
}

function classifyWriteError(error) {
  if (error?.code === CODES.STALE) return CODES.STALE
  const name = error?.name || ''
  const message = String(error?.message || '')
  if (name === 'QuotaExceededError' || /quota/i.test(message)) return CODES.QUOTA
  return CODES.UNAVAILABLE
}

function readLegacyDraft(sessionStorageLike) {
  if (!sessionStorageLike) return null
  try {
    const raw = sessionStorageLike.getItem(LEGACY_DRAFT_KEY)
    if (!raw) return null
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return null
    const messages = sanitizeMessages(parsed.messages)
    if (!hasUserText(messages)) return null
    return {
      messages,
      chatModeId: parsed.chatModeId || null,
      pendingModeId: parsed.pendingModeId || null,
      savedAt: parsed.savedAt || now(),
      fingerprint: fingerprintDraft({ messages }),
    }
  } catch {
    return null
  }
}

function emptyMeta() {
  return {
    id: META_ID,
    selectedId: null,
    legacyMigrationComplete: false,
    tombstoneAll: false,
    deletedIds: [],
    deletedFingerprints: [],
    schemaVersion: 2,
  }
}

function mergeMeta(raw) {
  const base = emptyMeta()
  if (!raw || typeof raw !== 'object') return base
  return {
    ...base,
    selectedId: raw.selectedId || null,
    legacyMigrationComplete: Boolean(raw.legacyMigrationComplete),
    tombstoneAll: Boolean(raw.tombstoneAll),
    deletedIds: Array.isArray(raw.deletedIds) ? raw.deletedIds.map(String) : [],
    deletedFingerprints: Array.isArray(raw.deletedFingerprints)
      ? raw.deletedFingerprints
      : (Array.isArray(raw.migratedFingerprints) ? raw.migratedFingerprints : []),
  }
}

function clearLegacyDraft(sessionStorageLike) {
  if (!sessionStorageLike) return
  try {
    sessionStorageLike.removeItem(LEGACY_DRAFT_KEY)
  } catch {
    /* ignore */
  }
}

function markLocalMigration(localStorageLike) {
  if (!localStorageLike) return
  try {
    localStorageLike.setItem(MIGRATION_KEY, '1')
  } catch {
    /* ignore */
  }
}

function createGuestLocalStore(options = {}) {
  const listeners = new Set()
  let backendPromise = null
  let channel = options.channel || null

  function emit(event) {
    listeners.forEach((fn) => {
      try {
        fn(event)
      } catch {
        /* ignore */
      }
    })
    if (channel && typeof channel.postMessage === 'function') {
      try {
        channel.postMessage(event)
      } catch {
        /* ignore */
      }
    }
  }

  async function resolveBackend() {
    if (options.backend) return options.backend
    if (backendPromise) return backendPromise
    backendPromise = (async () => {
      try {
        const db = await openIndexedDb()
        return createIndexedDbBackend(db)
      } catch {
        return createMemoryBackend()
      }
    })()
    return backendPromise
  }

  async function readMeta(backend) {
    return mergeMeta(await backend.getMeta())
  }

  function sessionStorageLike() {
    return options.sessionStorage
      || (typeof sessionStorage !== 'undefined' ? sessionStorage : null)
  }

  function localStorageLike() {
    return options.localStorage
      || (typeof localStorage !== 'undefined' ? localStorage : null)
  }

  async function markMigrationComplete(backend, meta, extra = {}) {
    const next = { ...meta, ...extra, legacyMigrationComplete: true }
    await backend.putMeta(next)
    markLocalMigration(localStorageLike())
    return next
  }

  async function listNormalized(backend) {
    const rows = await backend.listConversations()
    return (Array.isArray(rows) ? rows : [])
      .map((row) => normalizeConversation(row))
      .filter(Boolean)
      .sort((a, b) => b.updatedAt - a.updatedAt)
  }

  async function migrateLegacy(backend) {
    const session = sessionStorageLike()
    const draft = readLegacyDraft(session)
    let meta = await readMeta(backend)

    if (meta.legacyMigrationComplete || meta.tombstoneAll) {
      if (draft) clearLegacyDraft(session)
      return { migrated: false, meta, reason: 'complete' }
    }

    if (!draft) {
      meta = await markMigrationComplete(backend, meta)
      return { migrated: false, meta, reason: 'empty' }
    }

    if (meta.deletedFingerprints.includes(draft.fingerprint)) {
      meta = await markMigrationComplete(backend, meta)
      clearLegacyDraft(session)
      return { migrated: false, meta, reason: 'tombstone' }
    }

    const existing = await listNormalized(backend)
    const duplicate = existing.find((row) => fingerprintDraft(row) === draft.fingerprint)
    if (duplicate) {
      meta = await markMigrationComplete(backend, meta, {
        selectedId: meta.selectedId || duplicate.id,
        deletedFingerprints: [...new Set([...meta.deletedFingerprints, draft.fingerprint])],
      })
      clearLegacyDraft(session)
      return { migrated: false, meta, reason: 'duplicate', id: duplicate.id }
    }

    if (existing.length) {
      const newest = existing[0]
      if (newest.updatedAt >= (draft.savedAt || 0)) {
        meta = await markMigrationComplete(backend, meta)
        clearLegacyDraft(session)
        return { migrated: false, meta, reason: 'idb_newer' }
      }
    }

    const id = createId()
    const row = normalizeConversation(
      {
        id,
        title: 'New Chat',
        modeId: draft.chatModeId,
        pendingModeId: draft.pendingModeId,
        messages: draft.messages,
        createdAt: draft.savedAt,
        updatedAt: draft.savedAt,
        revision: 1,
      },
      id,
    )
    try {
      await backend.putConversation(row)
      const verified = await backend.getConversation(id)
      if (!verified) {
        return { migrated: false, meta, reason: 'unverified' }
      }
    } catch {
      return { migrated: false, meta, reason: 'write_failed' }
    }

    meta = await markMigrationComplete(backend, meta, {
      selectedId: meta.selectedId || id,
      deletedFingerprints: [...new Set([...meta.deletedFingerprints, draft.fingerprint])],
    })
    clearLegacyDraft(session)
    if (typeof options.onMigrated === 'function') {
      options.onMigrated({ from: 'sessionStorage', toId: id, fingerprint: draft.fingerprint })
    }
    emit({ type: 'migrated', conversationId: id, revision: 1 })
    return { migrated: true, meta, id }
  }

  async function pruneEmptyConversations(backend) {
    const listed = await listNormalized(backend)
    const emptyIds = listed.filter((row) => !hasUserText(row.messages)).map((row) => row.id)
    for (const id of emptyIds) {
      try {
        await backend.deleteConversation(id)
      } catch {
        /* ignore */
      }
    }
    const conversations = emptyIds.length ? await listNormalized(backend) : listed
    const meta = await readMeta(backend)
    if (meta.selectedId && emptyIds.includes(meta.selectedId)) {
      meta.selectedId = conversations[0]?.id || null
      await backend.putMeta(meta)
    }
    return { conversations, meta }
  }

  async function hydrate() {
    try {
      const backend = await resolveBackend()
      const migrated = await migrateLegacy(backend)
      const pruned = await pruneEmptyConversations(backend)
      const conversations = pruned.conversations
      const meta = pruned.meta
      return {
        ok: true,
        mode: backend.mode,
        conversations,
        selectedId: meta.selectedId,
        migratedId: migrated.id || null,
        legacyMigrationComplete: Boolean(meta.legacyMigrationComplete),
        tombstoneAll: Boolean(meta.tombstoneAll),
        durable: backend.mode === 'idb',
      }
    } catch {
      return {
        ok: false,
        mode: 'memory',
        code: CODES.UNAVAILABLE,
        conversations: [],
        selectedId: null,
        durable: false,
      }
    }
  }

  async function list() {
    const backend = await resolveBackend()
    return listNormalized(backend)
  }

  async function get(id) {
    if (!id) return null
    const backend = await resolveBackend()
    return normalizeConversation(await backend.getConversation(id))
  }

  async function put(input, { expectedRevision = null } = {}) {
    const messages = sanitizeMessages(input?.messages)
    if (messages.length > MAX_MESSAGES) {
      return { ok: false, code: CODES.TOO_LARGE }
    }
    const backend = await resolveBackend()
    try {
      const existing = input?.id ? normalizeConversation(await backend.getConversation(input.id)) : null
      if (
        existing
        && expectedRevision != null
        && Number(existing.revision) !== Number(expectedRevision)
      ) {
        return { ok: false, code: CODES.STALE, existing }
      }
      const id = existing?.id || String(input?.id || createId())
      const row = normalizeConversation(
        {
          ...existing,
          ...input,
          id,
          messages,
          createdAt: existing?.createdAt || input?.createdAt || now(),
          updatedAt: now(),
          revision: existing ? existing.revision + 1 : 1,
        },
        id,
      )
      const listed = await listNormalized(backend)
      if (!existing && listed.length >= MAX_CONVERSATIONS) {
        const empty = listed.filter((item) => !hasUserText(item.messages))
        if (empty[0]) await backend.deleteConversation(empty[0].id)
        else return { ok: false, code: CODES.QUOTA }
      }
      await backend.putConversation(row, { expectedRevision })
      emit({ type: 'put', conversationId: row.id, revision: row.revision, updatedAt: row.updatedAt })
      return { ok: true, conversation: row, revision: row.revision, mode: backend.mode }
    } catch (error) {
      if (error?.code === CODES.STALE) {
        return {
          ok: false,
          code: CODES.STALE,
          existing: normalizeConversation(error.existing) || null,
        }
      }
      return { ok: false, code: classifyWriteError(error) }
    }
  }

  async function create(partial = {}) {
    return put({
      id: createId(),
      title: partial.title || 'New Chat',
      modeId: partial.modeId || null,
      pendingModeId: partial.pendingModeId || null,
      messages: partial.messages || [],
      canvasView: partial.canvasView || 'chat',
    })
  }

  async function remove(id) {
    if (!id) return { ok: false, code: CODES.INVALID }
    const backend = await resolveBackend()
    try {
      const existing = normalizeConversation(await backend.getConversation(id))
      await backend.deleteConversation(id)
      const meta = await readMeta(backend)
      if (existing) {
        meta.deletedIds = [...new Set([...meta.deletedIds, id])]
        const fp = fingerprintDraft(existing)
        if (fp) meta.deletedFingerprints = [...new Set([...meta.deletedFingerprints, fp])]
      }
      if (meta.selectedId === id) {
        const remaining = await listNormalized(backend)
        meta.selectedId = remaining[0]?.id || null
      }
      await backend.putMeta(meta)
      emit({ type: 'delete', conversationId: id })
      return { ok: true }
    } catch (error) {
      return { ok: false, code: classifyWriteError(error) }
    }
  }

  async function clearAll() {
    const backend = await resolveBackend()
    try {
      const listed = await listNormalized(backend)
      const meta = await readMeta(backend)
      const deletedIds = [...new Set([...meta.deletedIds, ...listed.map((row) => row.id)])]
      const deletedFingerprints = [...new Set([
        ...meta.deletedFingerprints,
        ...listed.map((row) => fingerprintDraft(row)).filter(Boolean),
      ])]
      const draft = readLegacyDraft(sessionStorageLike())
      if (draft?.fingerprint) deletedFingerprints.push(draft.fingerprint)
      await backend.clearAll()
      await backend.putMeta({
        ...emptyMeta(),
        tombstoneAll: true,
        legacyMigrationComplete: true,
        deletedIds,
        deletedFingerprints: [...new Set(deletedFingerprints)],
      })
      clearLegacyDraft(sessionStorageLike())
      markLocalMigration(localStorageLike())
      emit({ type: 'clear' })
      return { ok: true }
    } catch (error) {
      return { ok: false, code: classifyWriteError(error) }
    }
  }

  async function setSelectedId(id) {
    const backend = await resolveBackend()
    const meta = await readMeta(backend)
    meta.selectedId = id || null
    await backend.putMeta(meta)
    emit({ type: 'select', conversationId: id || null })
    return { ok: true, selectedId: meta.selectedId }
  }

  function subscribe(fn) {
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  if (!channel && typeof window !== 'undefined' && typeof BroadcastChannel !== 'undefined') {
    try {
      channel = new BroadcastChannel(CHANNEL_NAME)
      channel.onmessage = (event) => {
        const data = event?.data
        if (!data || typeof data !== 'object') return
        listeners.forEach((fn) => {
          try {
            fn({ ...data, remote: true })
          } catch {
            /* ignore */
          }
        })
      }
    } catch {
      channel = null
    }
  }

  return {
    hydrate,
    list,
    get,
    put,
    create,
    remove,
    clearAll,
    setSelectedId,
    subscribe,
    mode: async () => (await resolveBackend()).mode,
  }
}

let defaultStore = null

function getDefaultGuestLocalStore() {
  if (!defaultStore) defaultStore = createGuestLocalStore()
  return defaultStore
}

function resetDefaultGuestLocalStore() {
  defaultStore = null
}

module.exports = {
  DB_NAME,
  CHANNEL_NAME,
  LEGACY_DRAFT_KEY,
  MIGRATION_KEY,
  MAX_MESSAGES,
  CODES,
  createId,
  sanitizeMessages,
  hasUserText,
  fingerprintDraft,
  guestStorageErrorMessage,
  createMemoryBackend,
  createGuestLocalStore,
  getDefaultGuestLocalStore,
  resetDefaultGuestLocalStore,
  readLegacyDraft,
}

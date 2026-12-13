const db = require('../db')
const { encrypt, decrypt, assertEncryptionConfigured } = require('../security/encryption')
const {
  CHAPTERS_MAX_PER_USER,
  CHAPTERS_MAX_ACCOUNT_BYTES,
  CHAPTERS_TITLE_MAX,
} = require('./chaptersLimits')
const mediaStore = require('./chaptersMediaStore')
const {
  putChapterObject,
  putChapterThumb,
  getChapterObject,
  chapterObjectExists,
  probeChapterObject,
  deleteChapterObject,
  sweepAbandonedUploads,
  sweepOrphanedObjects,
  thumbKey,
} = mediaStore

let schemaReady = null

function runtimeSchemaAllowed() {
  return process.env.PARLE_SYNTHETIC_LOCAL === '1' || process.env.CHAPTERS_ALLOW_RUNTIME_SCHEMA === '1'
}

async function ensureChaptersSchema() {
  if (!runtimeSchemaAllowed()) {
    schemaReady = schemaReady || Promise.resolve()
    await schemaReady
    return
  }
  if (!schemaReady) {
    schemaReady = db
      .query(`
        CREATE TABLE IF NOT EXISTS parle_chapters (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          mode TEXT NOT NULL CHECK (mode IN ('video', 'audio')),
          mime TEXT NOT NULL,
          duration_ms INTEGER NOT NULL,
          byte_size INTEGER NOT NULL,
          title_enc TEXT,
          recorded_at TIMESTAMPTZ NOT NULL,
          object_key TEXT NOT NULL,
          idempotency_key TEXT,
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_parle_chapters_user_recorded
          ON parle_chapters (user_id, recorded_at DESC);
        CREATE UNIQUE INDEX IF NOT EXISTS idx_parle_chapters_idempotency
          ON parle_chapters (user_id, idempotency_key)
          WHERE idempotency_key IS NOT NULL;
      `)
      .catch((error) => {
        schemaReady = null
        throw error
      })
  }
  await schemaReady
}

function publicChapter(row, { playable = true, hasThumb = false, availability = 'ok' } = {}) {
  let title = ''
  if (row.title_enc) {
    title = decrypt(row.title_enc) || ''
  }
  return {
    id: row.id,
    mode: row.mode,
    mime: row.mime,
    durationMs: row.duration_ms,
    durationSec: Math.round(Number(row.duration_ms) / 1000),
    byteSize: row.byte_size,
    title,
    recordedAt: row.recorded_at,
    createdAt: row.created_at,
    playable,
    availability,
    hasThumb: Boolean(hasThumb) && row.mode === 'video',
  }
}

async function listChapters(userId) {
  await ensureChaptersSchema()
  assertEncryptionConfigured()
  const result = await db.query(
    `SELECT id, user_id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, created_at
     FROM parle_chapters
     WHERE user_id = $1
     ORDER BY recorded_at DESC, created_at DESC`,
    [userId],
  )
  await maybeRecoverOrphans()
  return Promise.all(result.rows.map(async (row) => {
    const [media, hasThumb] = await Promise.all([
      mediaStore.probeChapterObject(row.object_key),
      row.mode === 'video' ? chapterObjectExists(thumbKey(row.user_id || '', row.id)) : false,
    ])
    const playable = media.state !== 'missing'
    return publicChapter(row, { playable, hasThumb, availability: media.state })
  }))
}

async function getChapterForUser(userId, chapterId) {
  await ensureChaptersSchema()
  const result = await db.query(
    `SELECT id, user_id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, created_at
     FROM parle_chapters
     WHERE id = $1 AND user_id = $2`,
    [chapterId, userId],
  )
  return result.rows[0] || null
}

async function findByIdempotency(userId, key) {
  if (!key) return null
  await ensureChaptersSchema()
  const result = await db.query(
    `SELECT id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, created_at
     FROM parle_chapters
     WHERE user_id = $1 AND idempotency_key = $2`,
    [userId, key],
  )
  return result.rows[0] || null
}

async function countChapters(userId) {
  await ensureChaptersSchema()
  const result = await db.query(
    `SELECT COUNT(*)::int AS count FROM parle_chapters WHERE user_id = $1`,
    [userId],
  )
  return result.rows[0]?.count || 0
}

function quotaError(kind) {
  const error = new Error('chapters_quota')
  error.statusCode = 429
  error.body = {
    error: kind === 'bytes'
      ? 'This account has reached a private storage safeguard. Your existing chapters were not deleted.'
      : 'This account has reached a recording-count safeguard. Your existing chapters were not deleted.',
  }
  return error
}

async function listKnownObjectKeys() {
  await ensureChaptersSchema()
  const result = await db.query('SELECT user_id, id, object_key FROM parle_chapters')
  const keys = new Set()
  for (const row of result.rows) {
    if (row.object_key) keys.add(row.object_key)
    keys.add(thumbKey(row.user_id, row.id))
  }
  return keys
}

let lastOrphanSweepAt = 0

async function recoverOrphanedChapterMedia(options = {}) {
  const parts = await sweepAbandonedUploads(options.abandoned || {}).catch(() => 0)
  const known = await listKnownObjectKeys().catch(() => new Set())
  const objects = await sweepOrphanedObjects({ knownKeys: known, ...(options.orphans || {}) })
  return { partsRemoved: parts || 0, objectsRemoved: objects || 0 }
}

async function maybeRecoverOrphans() {
  if (Date.now() - lastOrphanSweepAt < 10 * 60 * 1000) return
  lastOrphanSweepAt = Date.now()
  await recoverOrphanedChapterMedia().catch(() => {})
}

async function lockUser(client, userId) {
  await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [String(userId)])
}

async function userStillExists(client, userId) {
  const found = await client.query('SELECT 1 FROM users WHERE id = $1', [userId])
  return Boolean(found.rows[0])
}

async function createChapter(userId, {
  mode,
  mime,
  durationMs,
  bytes,
  title,
  recordedAt,
  idempotencyKey,
}) {
  await ensureChaptersSchema()
  assertEncryptionConfigured()
  await maybeRecoverOrphans()

  const existing = await findByIdempotency(userId, idempotencyKey)
  if (existing) return publicChapter(existing, { playable: true })

  const client = await db.pool.connect()
  let key = null
  try {
    await client.query('BEGIN')
    await lockUser(client, userId)
    if (!(await userStillExists(client, userId))) {
      const gone = new Error('chapters_account_gone')
      gone.statusCode = 401
      gone.body = { error: 'This account is no longer available.' }
      throw gone
    }
    const still = await client.query(
      `SELECT id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, created_at
       FROM parle_chapters WHERE user_id = $1 AND idempotency_key = $2`,
      [userId, idempotencyKey || null],
    )
    if (idempotencyKey && still.rows[0]) {
      await client.query('COMMIT')
      return publicChapter(still.rows[0], { playable: true })
    }
    const usage = await client.query(
      `SELECT COUNT(*)::int AS count, COALESCE(SUM(byte_size), 0)::bigint AS bytes
       FROM parle_chapters WHERE user_id = $1`,
      [userId],
    )
    const count = usage.rows[0]?.count || 0
    const used = Number(usage.rows[0]?.bytes || 0)
    if (count >= CHAPTERS_MAX_PER_USER) throw quotaError('count')
    if (used + bytes.length > CHAPTERS_MAX_ACCOUNT_BYTES) throw quotaError('bytes')

    const idResult = await client.query('SELECT gen_random_uuid() AS id')
    const id = idResult.rows[0].id
    key = await putChapterObject(userId, id, bytes)
    const clippedTitle = String(title || '').trim().slice(0, CHAPTERS_TITLE_MAX)
    const inserted = await client.query(
      `INSERT INTO parle_chapters
        (id, user_id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, idempotency_key)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
       RETURNING id, mode, mime, duration_ms, byte_size, title_enc, recorded_at, object_key, created_at`,
      [
        id,
        userId,
        mode,
        mime,
        durationMs,
        bytes.length,
        clippedTitle ? encrypt(clippedTitle) : null,
        recordedAt,
        key,
        idempotencyKey || null,
      ],
    )
    await client.query('COMMIT')
    if (inserted.rows[0]) return publicChapter(inserted.rows[0], { playable: true, hasThumb: false })
    throw new Error('chapters_save_conflict')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    if (key) await mediaStore.deleteChapterObject(key).catch(() => {})
    if (error?.code === '23505') {
      const raced = await findByIdempotency(userId, idempotencyKey)
      if (raced) return publicChapter(raced, { playable: true })
    }
    if (error?.code === '23503') {
      const gone = new Error('chapters_account_gone')
      gone.statusCode = 401
      gone.body = { error: 'This account is no longer available.' }
      throw gone
    }
    throw error
  } finally {
    client.release()
  }
}

async function readChapterMedia(userId, chapterId) {
  const row = await getChapterForUser(userId, chapterId)
  if (!row) return null
  const probe = await mediaStore.probeChapterObject(row.object_key)
  if (probe.state === 'missing') {
    return { row, buffer: null, missing: true, public: publicChapter(row, { playable: false, availability: 'missing' }) }
  }
  if (probe.state === 'unavailable') {
    const error = new Error('chapters_media_unavailable')
    error.statusCode = 503
    error.body = { error: 'This chapter could not be opened right now. Try again.' }
    throw error
  }
  const buffer = await getChapterObject(row.object_key)
  return { row, buffer, public: publicChapter(row, { playable: true, availability: 'ok' }) }
}

async function deleteChapter(userId, chapterId) {
  const row = await getChapterForUser(userId, chapterId)
  if (!row) return { ok: false, reason: 'missing' }
  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await lockUser(client, userId)
    const still = await client.query(
      `SELECT id, user_id, object_key FROM parle_chapters WHERE id = $1 AND user_id = $2`,
      [chapterId, userId],
    )
    if (!still.rows[0]) {
      await client.query('ROLLBACK')
      return { ok: false, reason: 'missing' }
    }
    try {
      await mediaStore.deleteChapterObject(still.rows[0].object_key)
    } catch (error) {
      await client.query('ROLLBACK')
      return { ok: false, reason: 'media', code: error?.code }
    }
    try {
      await mediaStore.deleteChapterObject(thumbKey(still.rows[0].user_id, still.rows[0].id))
    } catch (error) {
      await client.query('ROLLBACK')
      return { ok: false, reason: 'thumb', code: error?.code }
    }
    await client.query(`DELETE FROM parle_chapters WHERE id = $1 AND user_id = $2`, [chapterId, userId])
    await client.query('COMMIT')
    return { ok: true }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  } finally {
    client.release()
  }
}

async function purgeChaptersForUser(userId, { deleteUser = false } = {}) {
  await ensureChaptersSchema()
  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await lockUser(client, userId)
    await mediaStore.deleteChapterObjectsForUser(userId)
    await client.query(`DELETE FROM parle_chapters WHERE user_id = $1`, [userId])
    if (deleteUser) {
      await client.query('DELETE FROM users WHERE id = $1', [userId])
    }
    await client.query('COMMIT')
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    throw error
  } finally {
    client.release()
  }
}

module.exports = {
  ensureChaptersSchema,
  listChapters,
  getChapterForUser,
  createChapter,
  readChapterMedia,
  deleteChapter,
  purgeChaptersForUser,
  countChapters,
  publicChapter,
  saveChapterThumb,
  readChapterThumb,
  recoverOrphanedChapterMedia,
  runtimeSchemaAllowed,
  maybeRecoverOrphans,
}

async function saveChapterThumb(userId, chapterId, bytes, mime) {
  const client = await db.pool.connect()
  let key = null
  try {
    await client.query('BEGIN')
    await lockUser(client, userId)
    if (!(await userStillExists(client, userId))) return null
    const found = await client.query(
      `SELECT id, mode FROM parle_chapters WHERE id = $1 AND user_id = $2`,
      [chapterId, userId],
    )
    const row = found.rows[0]
    if (!row) {
      await client.query('ROLLBACK')
      return null
    }
    if (row.mode !== 'video') {
      const error = new Error('chapters_thumb_audio')
      error.statusCode = 400
      error.body = { error: 'Audio chapters do not use a photograph.' }
      throw error
    }
    key = await putChapterThumb(userId, chapterId, bytes)
    const still = await client.query(
      `SELECT id FROM parle_chapters WHERE id = $1 AND user_id = $2`,
      [chapterId, userId],
    )
    if (!still.rows[0] || !(await userStillExists(client, userId))) {
      await mediaStore.deleteChapterObject(key).catch(() => {})
      await client.query('ROLLBACK')
      return null
    }
    await client.query('COMMIT')
    return { key, mime, byteSize: bytes.length }
  } catch (error) {
    try {
      await client.query('ROLLBACK')
    } catch {
      /* ignore */
    }
    if (key) await mediaStore.deleteChapterObject(key).catch(() => {})
    throw error
  } finally {
    client.release()
  }
}

async function readChapterThumb(userId, chapterId) {
  const row = await getChapterForUser(userId, chapterId)
  if (!row || row.mode !== 'video') return null
  const key = thumbKey(userId, chapterId)
  if (!(await chapterObjectExists(key))) return null
  const buffer = await getChapterObject(key)
  return { row, buffer }
}

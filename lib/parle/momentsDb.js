const db = require('../db')
const { encrypt, decrypt, assertEncryptionConfigured } = require('../security/encryption')

let schemaReady = null
let guestKeyReady = null

async function ensureMomentsSchema() {
  if (!schemaReady) {
    schemaReady = db
      .query(`
        CREATE TABLE IF NOT EXISTS parle_moments (
          id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
          user_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
          conversation_id UUID,
          text_enc TEXT NOT NULL,
          source TEXT NOT NULL DEFAULT 'response'
            CHECK (source IN ('response', 'excerpt')),
          created_at TIMESTAMPTZ NOT NULL DEFAULT now()
        );
        CREATE INDEX IF NOT EXISTS idx_parle_moments_user_created
          ON parle_moments (user_id, created_at DESC);
      `)
      .catch((error) => {
        console.error('moments_schema_error', error?.message)
        schemaReady = null
        throw error
      })
  }
  await schemaReady
  if (!guestKeyReady) {
    guestKeyReady = db
      .query(`
        ALTER TABLE parle_moments
          ADD COLUMN IF NOT EXISTS guest_source_key TEXT;
        CREATE UNIQUE INDEX IF NOT EXISTS idx_parle_moments_guest_source
          ON parle_moments (user_id, guest_source_key)
          WHERE guest_source_key IS NOT NULL;
      `)
      .catch((error) => {
        console.error('moments_guest_key_schema_error', error?.message)
        guestKeyReady = null
        throw error
      })
  }
  return guestKeyReady
}

function publicMoment(row) {
  return {
    id: row.id,
    text: decrypt(row.text_enc),
    source: row.source,
    conversationId: row.conversation_id || null,
    createdAt: row.created_at,
    conversationAvailable: Boolean(row.conversation_id),
  }
}

async function listMoments(userId) {
  await ensureMomentsSchema()
  assertEncryptionConfigured()
  const result = await db.query(
    `SELECT id, conversation_id, text_enc, source, created_at
     FROM parle_moments
     WHERE user_id = $1
     ORDER BY created_at DESC`,
    [userId],
  )
  return result.rows.map(publicMoment)
}

async function createMoment(userId, { text, conversationId, source }) {
  await ensureMomentsSchema()
  assertEncryptionConfigured()
  const body = String(text || '').trim()
  if (!body) {
    const error = new Error('empty_moment')
    error.statusCode = 400
    error.body = { error: 'empty_moment' }
    throw error
  }
  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text))', [String(userId)])
    const existingRows = await client.query(
      `SELECT id, conversation_id, text_enc, source, created_at
       FROM parle_moments
       WHERE user_id = $1`,
      [userId],
    )
    const existing = existingRows.rows
      .map(publicMoment)
      .find((row) => row.text === body && (row.conversationId || null) === (conversationId || null))
    if (existing) {
      await client.query('COMMIT')
      return existing
    }
    const result = await client.query(
      `INSERT INTO parle_moments (user_id, conversation_id, text_enc, source)
       VALUES ($1, $2, $3, $4)
       RETURNING id, conversation_id, text_enc, source, created_at`,
      [userId, conversationId || null, encrypt(body), source === 'excerpt' ? 'excerpt' : 'response'],
    )
    await client.query('COMMIT')
    return publicMoment(result.rows[0])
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

async function deleteMoment(userId, momentId) {
  await ensureMomentsSchema()
  const result = await db.query(
    `DELETE FROM parle_moments WHERE id = $1 AND user_id = $2 RETURNING id`,
    [momentId, userId],
  )
  return Boolean(result.rows[0])
}

async function countMomentsForConversation(userId, conversationId) {
  await ensureMomentsSchema()
  const result = await db.query(
    `SELECT COUNT(*)::int AS count
     FROM parle_moments
     WHERE user_id = $1 AND conversation_id = $2`,
    [userId, conversationId],
  )
  return result.rows[0]?.count || 0
}

async function detachMomentsFromConversation(userId, conversationId) {
  await ensureMomentsSchema()
  await db.query(
    `UPDATE parle_moments
     SET conversation_id = NULL
     WHERE user_id = $1 AND conversation_id = $2`,
    [userId, conversationId],
  )
}

async function deleteMomentsForConversation(userId, conversationId) {
  await ensureMomentsSchema()
  await db.query(
    `DELETE FROM parle_moments WHERE user_id = $1 AND conversation_id = $2`,
    [userId, conversationId],
  )
}

module.exports = {
  ensureMomentsSchema,
  listMoments,
  createMoment,
  deleteMoment,
  countMomentsForConversation,
  detachMomentsFromConversation,
  deleteMomentsForConversation,
}

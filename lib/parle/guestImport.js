const { sanitizeChatMessage } = require('../security/sanitize')
const db = require('../db')
const { encrypt } = require('../security/encryption')
const { assertV2WritesAllowed } = require('./v2Rollout')

const MAX_IMPORT_MESSAGES = 200
const GUEST_IMPORT_KEY = 'guest_import:v1'
const LOCK_KEY = 872451903

function collectGuestMessages(incoming) {
  const messages = []
  let lastAt = 0
  const rows = Array.isArray(incoming) ? incoming.slice(0, MAX_IMPORT_MESSAGES) : []

  for (const raw of rows) {
    if (raw?.ephemeral) continue
    const role = raw?.role === 'user' || raw?.role === 'assistant' ? raw.role : null
    const text = sanitizeChatMessage(raw?.text)
    if (!role || !text) continue

    let createdAt = new Date(typeof raw.at === 'number' ? raw.at : Date.now())
    if (Number.isNaN(createdAt.getTime())) createdAt = new Date()
    if (createdAt.getTime() <= lastAt) {
      createdAt = new Date(lastAt + 1)
    }
    lastAt = createdAt.getTime()
    messages.push({ role, text, createdAt })
  }
  return messages
}

function planGuestImport(existingCount, incoming) {
  if (Number(existingCount) > 0) {
    return { skip: true, messages: [] }
  }
  return { skip: false, messages: collectGuestMessages(incoming) }
}

function planGuestV2Import(incoming) {
  const messages = collectGuestMessages(incoming)
  return { skip: !messages.length, messages }
}

async function persistGuestImportToV2(userId, incoming) {
  const plan = planGuestV2Import(incoming)
  if (plan.skip) {
    return { ok: true, imported: 0, skipped: true, conversationId: null }
  }
  await assertV2WritesAllowed()

  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1, hashtext($2::text))', [
      LOCK_KEY,
      String(userId),
    ])

    let conversation = await client.query(
      `SELECT * FROM conversations
       WHERE user_id = $1 AND legacy_import_key = $2
       LIMIT 1`,
      [userId, GUEST_IMPORT_KEY],
    )
    if (!conversation.rows[0]) {
      try {
        conversation = await client.query(
          `INSERT INTO conversations
            (user_id, status, origin, legacy_import_key, mode_id)
           VALUES ($1, 'active', 'guest_import', $2, 'cross')
           RETURNING *`,
          [userId, GUEST_IMPORT_KEY],
        )
      } catch (error) {
        if (error && error.code !== '23505') throw error
        conversation = await client.query(
          `SELECT * FROM conversations
           WHERE user_id = $1 AND legacy_import_key = $2
           LIMIT 1`,
          [userId, GUEST_IMPORT_KEY],
        )
      }
    }
    const wrap = conversation.rows[0]
    if (!wrap) throw new Error('guest_import_conversation_missing')
    if (wrap.origin === 'legacy_timeline') {
      throw new Error('guest_import_refusing_legacy_timeline')
    }

    const existing = await client.query(
      `SELECT seq, role, created_at
       FROM conversation_messages
       WHERE conversation_id = $1 AND user_id = $2
       ORDER BY seq ASC`,
      [wrap.id, userId],
    )
    let nextSeq = existing.rows.length + 1
    let imported = 0
    for (let i = existing.rows.length; i < plan.messages.length; i += 1) {
      const row = plan.messages[i]
      await client.query(
        `INSERT INTO conversation_messages
          (conversation_id, user_id, role, seq, text_enc, created_at)
         VALUES ($1, $2, $3, $4, $5, $6)`,
        [wrap.id, userId, row.role, nextSeq, encrypt(row.text), row.createdAt],
      )
      nextSeq += 1
      imported += 1
    }

    if (imported > 0) {
      await client.query(
        `UPDATE conversations
         SET last_message_at = (
               SELECT MAX(created_at) FROM conversation_messages WHERE conversation_id = $1
             ),
             updated_at = now()
         WHERE id = $1 AND user_id = $2`,
        [wrap.id, userId],
      )
    }

    await client.query('COMMIT')
    return {
      ok: true,
      imported,
      skipped: imported === 0 && existing.rows.length > 0,
      conversationId: wrap.id,
      origin: wrap.origin,
    }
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
  MAX_IMPORT_MESSAGES,
  GUEST_IMPORT_KEY,
  planGuestImport,
  planGuestV2Import,
  persistGuestImportToV2,
}

const { sanitizeChatMessage } = require('../security/sanitize')
const db = require('../db')
const { encrypt, decrypt } = require('../security/encryption')
const { assertV2WritesAllowed } = require('./v2Rollout')
const { resolveHistoricalModeId, getModeById, DEFAULT_MODE } = require('./modes')
const { ensureMomentsSchema } = require('./momentsDb')
const { allowSyntheticFaults } = require('./devRuntime')

const MAX_IMPORT_MESSAGES = 200
const MAX_IMPORT_CONVERSATIONS = 40
const MAX_CONVERSATION_MESSAGES = 2000
const MAX_IMPORT_MOMENTS = 200
const GUEST_IMPORT_KEY = 'guest_import:v1'
const CONV_IMPORT_PREFIX = 'guest_conv:v1:'
const MOMENT_IMPORT_PREFIX = 'guest_moment:v1:'
const LOCK_KEY = 872451903
const BATCH_LOCK_KEY = 872451904

function consentRequiredError() {
  const error = new Error('consent_required')
  error.statusCode = 400
  error.body = { error: 'consent_required' }
  return error
}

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

function preserveImportedModeId(id) {
  const historical = resolveHistoricalModeId(id)
  const known = getModeById(historical)
  if (known && known.id === historical) return historical
  return DEFAULT_MODE.id
}

function guestConversationImportKey(guestId) {
  const id = String(guestId || '').trim().slice(0, 80)
  if (!/^[a-zA-Z0-9._:-]+$/.test(id)) return null
  return `${CONV_IMPORT_PREFIX}${id}`
}

function guestMomentImportKey(guestId) {
  const id = String(guestId || '').trim().slice(0, 80)
  if (!id) return null
  if (!/^[a-zA-Z0-9._:-]+$/.test(id)) return null
  return `${MOMENT_IMPORT_PREFIX}${id}`
}

function collectConversationMessages(incoming) {
  const messages = []
  let lastAt = 0
  const rows = Array.isArray(incoming) ? incoming.slice(0, MAX_CONVERSATION_MESSAGES) : []
  for (const raw of rows) {
    if (raw?.ephemeral) continue
    const role = raw?.role === 'user' || raw?.role === 'assistant' ? raw.role : null
    const text = sanitizeChatMessage(raw?.text)
    if (!role || !text) continue
    let createdAt = new Date(typeof raw.at === 'number' ? raw.at : raw.createdAt || Date.now())
    if (Number.isNaN(createdAt.getTime())) createdAt = new Date()
    if (createdAt.getTime() <= lastAt) createdAt = new Date(lastAt + 1)
    lastAt = createdAt.getTime()
    messages.push({ role, text, createdAt })
  }
  return messages
}

function planGuestConversationsImport(incomingConversations, incomingMoments) {
  const conversations = []
  const seen = new Set()
  const rows = Array.isArray(incomingConversations)
    ? incomingConversations.slice(0, MAX_IMPORT_CONVERSATIONS)
    : []
  for (const raw of rows) {
    const guestId = String(raw?.guestId || raw?.id || '').trim()
    const importKey = guestConversationImportKey(guestId)
    if (!importKey || seen.has(importKey)) continue
    const messages = collectConversationMessages(raw?.messages)
    if (!messages.length) continue
    seen.add(importKey)
    const title = String(raw?.title || '').trim().slice(0, 80)
    conversations.push({
      guestId,
      importKey,
      title: title && title !== 'New Chat' ? title : '',
      modeId: preserveImportedModeId(raw?.modeId || raw?.pendingModeId),
      createdAt: Number(raw?.createdAt) > 0 ? new Date(Number(raw.createdAt)) : messages[0].createdAt,
      messages,
    })
  }

  const moments = []
  const momentSeen = new Set()
  const momentRows = Array.isArray(incomingMoments) ? incomingMoments.slice(0, MAX_IMPORT_MOMENTS) : []
  for (const raw of momentRows) {
    const guestId = String(raw?.guestId || raw?.id || '').trim()
    const importKey = guestMomentImportKey(guestId)
    const text = sanitizeChatMessage(raw?.text)
    if (!importKey || !text || momentSeen.has(importKey)) continue
    momentSeen.add(importKey)
    let createdAt = new Date(raw?.createdAt || Date.now())
    if (Number.isNaN(createdAt.getTime())) createdAt = new Date()
    moments.push({
      guestId,
      importKey,
      text,
      source: raw?.source === 'excerpt' ? 'excerpt' : 'response',
      guestConversationId: raw?.guestConversationId || raw?.conversationId || null,
      createdAt,
    })
  }

  return { conversations, moments }
}

function messagesPrefixMatch(existingPlain, incoming) {
  const limit = Math.min(existingPlain.length, incoming.length)
  for (let i = 0; i < limit; i += 1) {
    if (existingPlain[i].role !== incoming[i].role || existingPlain[i].text !== incoming[i].text) {
      return false
    }
  }
  return true
}

function syntheticImportFail(body, env = process.env) {
  if (!allowSyntheticFaults(env)) return null
  const code = String(body?.testFail || '')
  if (!code) return null
  return code
}

async function persistGuestConversationsImport(userId, body = {}) {
  if (body?.consent !== true) throw consentRequiredError()
  const failAt = syntheticImportFail(body)
  if (failAt === 'before') {
    const error = new Error('synthetic_import_before')
    error.statusCode = 503
    error.body = { error: 'write_unavailable' }
    throw error
  }
  const ownerId = String(userId)
  if (body?.userId && String(body.userId) !== ownerId) {
    const error = new Error('owner_mismatch')
    error.statusCode = 400
    error.body = { error: 'owner_mismatch' }
    throw error
  }

  const plan = planGuestConversationsImport(body.conversations, body.moments)
  if (!plan.conversations.length && !plan.moments.length) {
    return {
      ok: true,
      importedConversations: 0,
      importedMessages: 0,
      importedMoments: 0,
      skipped: true,
      mappings: [],
      failed: [],
    }
  }

  await assertV2WritesAllowed()
  await ensureMomentsSchema()

  const client = await db.pool.connect()
  const mappings = []
  const failed = []
  let importedConversations = 0
  let importedMessages = 0
  let importedMoments = 0
  const idByGuest = new Map()
  let committed = false

  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock($1, hashtext($2::text))', [
      BATCH_LOCK_KEY,
      ownerId,
    ])

    for (const conv of plan.conversations) {
      try {
        await client.query('SAVEPOINT conv_import')
        let conversation = await client.query(
          `SELECT * FROM conversations
           WHERE user_id = $1 AND legacy_import_key = $2
           LIMIT 1`,
          [ownerId, conv.importKey],
        )
        if (!conversation.rows[0]) {
          try {
            conversation = await client.query(
              `INSERT INTO conversations
                (user_id, status, origin, legacy_import_key, mode_id, title_enc, created_at, last_message_at)
               VALUES ($1, 'active', 'guest_import', $2, $3, $4, $5, $6)
               RETURNING *`,
              [
                ownerId,
                conv.importKey,
                conv.modeId,
                conv.title ? encrypt(conv.title) : null,
                conv.createdAt,
                conv.messages[conv.messages.length - 1].createdAt,
              ],
            )
          } catch (error) {
            if (error?.code !== '23505') throw error
            conversation = await client.query(
              `SELECT * FROM conversations
               WHERE user_id = $1 AND legacy_import_key = $2
               LIMIT 1`,
              [ownerId, conv.importKey],
            )
          }
        }
        const wrap = conversation.rows[0]
        if (!wrap || wrap.origin === 'legacy_timeline') {
          throw new Error('guest_import_refusing_legacy_timeline')
        }

        const existing = await client.query(
          `SELECT seq, role, text_enc FROM conversation_messages
           WHERE conversation_id = $1 AND user_id = $2
           ORDER BY seq ASC`,
          [wrap.id, ownerId],
        )
        const existingPlain = existing.rows.map((row) => ({
          role: row.role,
          text: decrypt(row.text_enc),
        }))
        if (existingPlain.length && !messagesPrefixMatch(existingPlain, conv.messages)) {
          await client.query('RELEASE SAVEPOINT conv_import')
          idByGuest.set(conv.guestId, wrap.id)
          mappings.push({
            guestId: conv.guestId,
            conversationId: wrap.id,
            imported: 0,
            skipped: true,
            conflict: true,
          })
          continue
        }
        let nextSeq = existing.rows.length + 1
        let added = 0
        for (let i = existing.rows.length; i < conv.messages.length; i += 1) {
          const row = conv.messages[i]
          await client.query(
            `INSERT INTO conversation_messages
              (conversation_id, user_id, role, seq, text_enc, created_at)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [wrap.id, ownerId, row.role, nextSeq, encrypt(row.text), row.createdAt],
          )
          nextSeq += 1
          added += 1
        }
        if (added > 0) {
          await client.query(
            `UPDATE conversations
             SET last_message_at = (
                   SELECT MAX(created_at) FROM conversation_messages WHERE conversation_id = $1
                 ),
                 updated_at = now()
             WHERE id = $1 AND user_id = $2`,
            [wrap.id, ownerId],
          )
        }
        await client.query('RELEASE SAVEPOINT conv_import')
        importedMessages += added
        if (existing.rows.length === 0 && added > 0) importedConversations += 1
        idByGuest.set(conv.guestId, wrap.id)
        mappings.push({
          guestId: conv.guestId,
          conversationId: wrap.id,
          imported: added,
          skipped: added === 0,
          appended: added > 0 && existing.rows.length > 0,
        })
      } catch {
        try {
          await client.query('ROLLBACK TO SAVEPOINT conv_import')
        } catch {
          /* ignore */
        }
        failed.push({ guestId: conv.guestId, error: 'conversation_import_failed' })
      }
    }

    for (const moment of plan.moments) {
      try {
        await client.query('SAVEPOINT moment_import')
        const mappedId = moment.guestConversationId
          ? idByGuest.get(moment.guestConversationId) || null
          : null
        const existingMoment = await client.query(
          `SELECT id FROM parle_moments
           WHERE user_id = $1 AND guest_source_key = $2
           LIMIT 1`,
          [ownerId, moment.importKey],
        )
        if (!existingMoment.rows[0]) {
          await client.query(
            `INSERT INTO parle_moments
              (user_id, conversation_id, text_enc, source, created_at, guest_source_key)
             VALUES ($1, $2, $3, $4, $5, $6)`,
            [
              ownerId,
              mappedId,
              encrypt(moment.text),
              moment.source,
              moment.createdAt,
              moment.importKey,
            ],
          )
          importedMoments += 1
        }
        await client.query('RELEASE SAVEPOINT moment_import')
      } catch {
        try {
          await client.query('ROLLBACK TO SAVEPOINT moment_import')
        } catch {
          /* ignore */
        }
        failed.push({ guestId: moment.guestId, error: 'moment_import_failed' })
      }
    }

    if (failAt === 'db') {
      throw new Error('synthetic_import_db')
    }
    await client.query('COMMIT')
    committed = true
    if (failAt === 'after_commit') {
      const error = new Error('synthetic_import_after_commit')
      error.statusCode = 503
      error.body = { error: 'write_unconfirmed', committed: true }
      throw error
    }
    return {
      ok: failed.length === 0 || mappings.length > 0 || importedMoments > 0,
      importedConversations,
      importedMessages,
      importedMoments,
      skipped: importedConversations === 0 && importedMessages === 0 && importedMoments === 0,
      mappings,
      failed,
    }
  } catch (error) {
    if (!committed) {
      try {
        await client.query('ROLLBACK')
      } catch {
        /* ignore */
      }
    }
    throw error
  } finally {
    client.release()
  }
}

module.exports = {
  MAX_IMPORT_MESSAGES,
  MAX_IMPORT_CONVERSATIONS,
  MAX_CONVERSATION_MESSAGES,
  GUEST_IMPORT_KEY,
  CONV_IMPORT_PREFIX,
  planGuestImport,
  planGuestV2Import,
  planGuestConversationsImport,
  persistGuestImportToV2,
  persistGuestConversationsImport,
  guestConversationImportKey,
  preserveImportedModeId,
  messagesPrefixMatch,
}

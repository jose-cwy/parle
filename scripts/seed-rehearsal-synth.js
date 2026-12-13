#!/usr/bin/env node
/**
 * Idempotent synthetic fixtures for the schema-only rehearsal branch only.
 */
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const {
  resolveRehearsalUrl,
  applyRehearsalEncryptionKey,
  publicHost,
} = require('./rehearsalEnv')
const { assertSynthRehearsalIdentity, REQUIRED_BRANCH } = require('./synthRehearsalGuard')
const { encrypt, decrypt } = require('../lib/security/encryption')

loadEnvLocal()
process.env.DATABASE_URL = resolveRehearsalUrl()
applyRehearsalEncryptionKey()

const MODES = ['cross', 'emotional', 'logical', 'vent']
const USERS = [
  { email: 'testuser_a@parle.test', name: 'testuser_a' },
  { email: 'testuser_b@parle.test', name: 'testuser_b' },
  { email: 'testuser_guest_empty@parle.test', name: 'testuser_guest_empty' },
]
const PASSWORD = 'TestPassword123!'
const GUEST_IMPORT_KEY = 'p16c4b-guest-import-v1'
const GUEST_MOMENT_KEY = 'p16c4b-guest-moment-v1'

async function assertWritableIdentity(client) {
  const snapshot = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
  })
  await snapshot.connect()
  try {
    return await assertSynthRehearsalIdentity(snapshot, { allowSyntheticUsers: true })
  } finally {
    await snapshot.end().catch(() => {})
  }
}

async function upsertUser(client, { email, name }, passwordHash) {
  const existing = await client.query('SELECT id FROM users WHERE email = $1', [email])
  if (existing.rows[0]) {
    await client.query(
      `UPDATE users SET
         password = $1,
         preferred_name = COALESCE(preferred_name, $2),
         memory_enabled = COALESCE(memory_enabled, FALSE),
         personalisation_enabled = COALESCE(personalisation_enabled, FALSE),
         training_consent = COALESCE(training_consent, FALSE),
         email_verified_at = COALESCE(email_verified_at, now())
       WHERE email = $3`,
      [passwordHash, name, email],
    )
    return { email, id: existing.rows[0].id, action: 'updated' }
  }
  const inserted = await client.query(
    `INSERT INTO users (
       email, password, preferred_name, memory_enabled, personalisation_enabled,
       training_consent, email_verified_at
     )
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id`,
    [email, passwordHash, name],
  )
  return { email, id: inserted.rows[0].id, action: 'created' }
}

async function ensureConversation(client, userId, { modeId, origin, title, legacyImportKey }) {
  if (legacyImportKey) {
    const found = await client.query(
      `SELECT id FROM conversations
       WHERE user_id = $1 AND origin = $2 AND legacy_import_key = $3
       LIMIT 1`,
      [userId, origin, legacyImportKey],
    )
    if (found.rows[0]) return { id: found.rows[0].id, created: false }
  } else {
    const found = await client.query(
      `SELECT id FROM conversations
       WHERE user_id = $1 AND origin = $2 AND mode_id = $3 AND status = 'active'
       ORDER BY created_at ASC
       LIMIT 1`,
      [userId, origin, modeId],
    )
    if (found.rows[0]) {
      await client.query(
        `UPDATE conversations SET title_enc = $1, updated_at = now() WHERE id = $2 AND user_id = $3`,
        [encrypt(title), found.rows[0].id, userId],
      )
      return { id: found.rows[0].id, created: false }
    }
  }
  const inserted = await client.query(
    `INSERT INTO conversations (
       user_id, mode_id, origin, status, title_enc, legacy_import_key, last_message_at
     )
     VALUES ($1, $2, $3, 'active', $4, $5, now())
     RETURNING id`,
    [userId, modeId, origin, encrypt(title), legacyImportKey || null],
  )
  return { id: inserted.rows[0].id, created: true }
}

async function ensureMessagePair(client, userId, conversationId, userText, assistantText) {
  const count = await client.query(
    `SELECT count(*)::int AS n FROM conversation_messages WHERE conversation_id = $1 AND user_id = $2`,
    [conversationId, userId],
  )
  if (count.rows[0].n >= 2) return { created: false }
  await client.query(
    `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
     VALUES ($1, $2, 'user', 1, $3), ($1, $2, 'assistant', 2, $4)`,
    [conversationId, userId, encrypt(userText), encrypt(assistantText)],
  )
  return { created: true }
}

async function ensureMoment(client, userId, { text, conversationId, source, guestSourceKey }) {
  if (guestSourceKey) {
    const found = await client.query(
      `SELECT id FROM parle_moments WHERE user_id = $1 AND guest_source_key = $2`,
      [userId, guestSourceKey],
    )
    if (found.rows[0]) return { id: found.rows[0].id, created: false }
    const inserted = await client.query(
      `INSERT INTO parle_moments (user_id, conversation_id, text_enc, source, guest_source_key)
       VALUES ($1, $2, $3, $4, $5)
       RETURNING id`,
      [userId, conversationId || null, encrypt(text), source, guestSourceKey],
    )
    return { id: inserted.rows[0].id, created: true }
  }
  if (conversationId) {
    const found = await client.query(
      `SELECT id FROM parle_moments WHERE user_id = $1 AND conversation_id = $2 ORDER BY created_at ASC LIMIT 1`,
      [userId, conversationId],
    )
    if (found.rows[0]) return { id: found.rows[0].id, created: false }
  } else {
    const found = await client.query(
      `SELECT id FROM parle_moments
       WHERE user_id = $1 AND conversation_id IS NULL AND guest_source_key IS NULL
       ORDER BY created_at ASC LIMIT 1`,
      [userId],
    )
    if (found.rows[0]) return { id: found.rows[0].id, created: false }
  }
  const inserted = await client.query(
    `INSERT INTO parle_moments (user_id, conversation_id, text_enc, source)
     VALUES ($1, $2, $3, $4)
     RETURNING id`,
    [userId, conversationId || null, encrypt(text), source],
  )
  return { id: inserted.rows[0].id, created: true }
}

async function main() {
  const identity = await assertWritableIdentity()
  const client = new Client({
    connectionString: process.env.DATABASE_URL,
    ssl: { rejectUnauthorized: true },
  })
  await client.connect()
  try {
    const live = await client.query(`select current_setting('neon.branch_id', true) as branch_id`)
    if (live.rows[0].branch_id !== REQUIRED_BRANCH) {
      throw new Error(`write client on ${live.rows[0].branch_id}`)
    }
    const passwordHash = await bcrypt.hash(PASSWORD, 10)
    const users = {}
    for (const spec of USERS) {
      users[spec.email] = await upsertUser(client, spec, passwordHash)
    }
    const userA = users['testuser_a@parle.test'].id
    const userB = users['testuser_b@parle.test'].id
    const convos = []
    for (const modeId of MODES) {
      const convo = await ensureConversation(client, userA, {
        modeId,
        origin: 'live',
        title: `p16c4b-${modeId}`,
      })
      await ensureMessagePair(
        client,
        userA,
        convo.id,
        `synthetic ${modeId} user turn`,
        `synthetic ${modeId} assistant turn`,
      )
      convos.push({ modeId, origin: 'live', ...convo })
    }
    const other = await ensureConversation(client, userB, {
      modeId: 'cross',
      origin: 'live',
      title: 'p16c4b-b-cross',
    })
    await ensureMessagePair(
      client,
      userB,
      other.id,
      'synthetic b user turn',
      'synthetic b assistant turn',
    )
    const guest = await ensureConversation(client, userA, {
      modeId: 'cross',
      origin: 'guest_import',
      title: 'p16c4b-guest-import',
      legacyImportKey: GUEST_IMPORT_KEY,
    })
    await ensureMessagePair(
      client,
      userA,
      guest.id,
      'synthetic guest import user turn',
      'synthetic guest import assistant turn',
    )
    const linked = await ensureMoment(client, userA, {
      text: 'synthetic linked moment',
      conversationId: convos[0].id,
      source: 'response',
    })
    const detached = await ensureMoment(client, userA, {
      text: 'synthetic detached moment',
      conversationId: null,
      source: 'excerpt',
    })
    const guestMoment = await ensureMoment(client, userA, {
      text: 'synthetic guest moment',
      conversationId: guest.id,
      source: 'response',
      guestSourceKey: GUEST_MOMENT_KEY,
    })
    const sample = await client.query(
      `SELECT text_enc FROM conversation_messages WHERE user_id = $1 ORDER BY created_at ASC LIMIT 1`,
      [userA],
    )
    const roundTrip = decrypt(sample.rows[0].text_enc)
    if (!String(roundTrip).startsWith('synthetic ')) {
      throw new Error('encryption round-trip mismatch')
    }
    console.log(JSON.stringify({
      host: publicHost(process.env.DATABASE_URL),
      identity,
      users: Object.values(users).map((row) => ({ email: row.email, action: row.action })),
      conversations: convos.length + 2,
      moments: { linked: linked.id ? 'ok' : 'missing', detached: detached.id ? 'ok' : 'missing', guest: guestMoment.id ? 'ok' : 'missing' },
      encrypt_roundtrip: true,
    }))
  } finally {
    await client.end().catch(() => {})
  }
}

main().catch((error) => {
  console.error(String(error.message || error).replace(/postgresql:\/\/[^@]+@/gi, 'postgresql://redacted@').slice(0, 300))
  process.exit(1)
})

#!/usr/bin/env node
/**
 * Stubbed session-end extraction against the isolated synthetic database.
 * Confirms memory-off skips new extraction and deleted conversations are ignored.
 */
const { assertIsolatedDatabaseUrl } = require('../../../lib/parle/assertIsolatedDatabase')

async function main() {
  const memoryUserId = process.argv[2]
  const deletedUserId = process.argv[3]
  assertIsolatedDatabaseUrl(process.env.DATABASE_URL, { purpose: 'p43b-extract' })
  process.env.PARLE_SESSION_END_STUB = '1'
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  process.env.PARLE_SESSION_SUMMARY_GENERATE = 'on'
  process.env.OPENAI_API_KEY = process.env.OPENAI_API_KEY || 'sk-not-used-p43b'

  const db = require('../../../lib/db')
  const { encrypt } = require('../../../lib/security/encryption')
  const { runSessionEnd } = require('../../../lib/parle/sessionEndMemory')
  const { loadLivingProfile } = require('../../../lib/parle/livingProfile')
  const { getLastSessionSummary } = require('../../../lib/parle/preferences')

  async function insertConversation(userId) {
    const row = await db.query(
      `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
       VALUES ($1, 'cross', 'live', 'active', now())
       RETURNING id`,
      [userId],
    )
    return row.rows[0].id
  }

  async function insertMessage(conversationId, userId, text) {
    await db.query(
      `INSERT INTO conversation_messages (conversation_id, user_id, role, seq, text_enc)
       VALUES ($1, $2, 'user', 1, $3)`,
      [conversationId, userId, encrypt(text)],
    )
  }

  const offConv = await insertConversation(memoryUserId)
  await insertMessage(offConv, memoryUserId, 'Please remember Priya from the night class.')
  const offResult = await runSessionEnd({
    userId: memoryUserId,
    body: { sessionId: require('crypto').randomUUID(), conversationId: offConv },
  })
  const offLiving = await loadLivingProfile(memoryUserId)
  const offSummary = await getLastSessionSummary(memoryUserId)
  const priyaWhileOff = JSON.stringify(offLiving || {}).toLowerCase().includes('priya')
  if (priyaWhileOff) {
    throw new Error('memory-off still extracted Priya')
  }
  if (offSummary.summary) {
    throw new Error('memory-off still wrote a last-session summary')
  }

  await db.query('UPDATE users SET memory_enabled = TRUE WHERE id = $1', [memoryUserId])
  const onConv = await insertConversation(memoryUserId)
  await insertMessage(onConv, memoryUserId, 'Please remember Priya from the night class.')
  await runSessionEnd({
    userId: memoryUserId,
    body: { sessionId: require('crypto').randomUUID(), conversationId: onConv },
  })
  const onLiving = await loadLivingProfile(memoryUserId)
  const onSummary = await getLastSessionSummary(memoryUserId)
  const priyaAfterReenable = JSON.stringify(onLiving || {}).toLowerCase().includes('priya')

  const kendraConv = await insertConversation(memoryUserId)
  await insertMessage(kendraConv, memoryUserId, 'Please remember Kendra from the rooftop.')
  await runSessionEnd({
    userId: memoryUserId,
    body: { sessionId: require('crypto').randomUUID(), conversationId: kendraConv },
  })
  const afterKendra = await loadLivingProfile(memoryUserId)
  const kendraResurrected = (afterKendra?.facts || []).some((f) => /kendra/i.test(`${f.key} ${f.text}`))
  const tombstoneKept = (afterKendra?.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))

  const deletedConv = await insertConversation(deletedUserId)
  await insertMessage(deletedConv, deletedUserId, 'Please remember Jordan the neighbour.')
  await db.query(`UPDATE conversations SET status = 'deleted', updated_at = now() WHERE id = $1`, [deletedConv])
  const deletedResult = await runSessionEnd({
    userId: deletedUserId,
    body: { sessionId: require('crypto').randomUUID(), conversationId: deletedConv },
  })
  const deletedLiving = await loadLivingProfile(deletedUserId)
  const jordanExtracted = JSON.stringify(deletedLiving || {}).toLowerCase().includes('jordan')

  const out = {
    memoryOffSkipped: offResult?.skipped || null,
    priyaExtractedWhileOff: priyaWhileOff,
    summaryWhileOff: offSummary.summary,
    priyaExtractedAfterReenable: priyaAfterReenable,
    summaryAfterReenable: Boolean(onSummary.summary),
    deletedConversationSkipped: deletedResult?.skipped || null,
    jordanExtractedFromDeletedConversation: jordanExtracted,
    kendraResurrectedAfterSessionEnd: kendraResurrected,
    tombstoneKeptAfterSessionEnd: tombstoneKept,
  }
  if (!priyaAfterReenable) {
    throw new Error(`re-enabled memory did not extract Priya: ${JSON.stringify(out)}`)
  }
  if (deletedResult?.skipped !== 'not_found' || jordanExtracted) {
    throw new Error(`deleted conversation still contributed to extraction: ${JSON.stringify(out)}`)
  }
  if (kendraResurrected || !tombstoneKept) {
    throw new Error(`tombstoned Kendra returned after session-end: ${JSON.stringify(out)}`)
  }
  process.stdout.write(`${JSON.stringify(out)}\n`)
  await db.pool.end()
}

main().catch(async (error) => {
  console.error(String(error.message || error))
  try {
    await require('../../../lib/db').pool.end()
  } catch {
    /* ignore */
  }
  process.exit(1)
})

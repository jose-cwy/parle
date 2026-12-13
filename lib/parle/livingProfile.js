const fs = require('fs')
const db = require('../db')
const { encrypt, decrypt } = require('../security/encryption')
const { getUserSettings } = require('./userSettings')
const { openaiChatComplete } = require('../openai')
const {
  emptyProfile,
  fadeAndCap,
  overlayPreferenceKnobs,
  mergeSessionSignals,
  mergeFeedbackSignals,
  mergeExtractedFacts,
  toPublicItems,
  deleteFactById,
  applyTombstones,
  unionDeletedKeys,
} = require('./livingProfileCore')
const {
  loadMemoryLifecycle,
  bumpMemoryGeneration,
  conversationSnapshotUnchanged,
  lockAndVerifyConversationFingerprint,
} = require('./memoryLifecycle')
const { memoryOpsBEnabled, mergeOptionB } = require('./livingMemoryOps')
const { extractConservativeFacts } = require('./conservativeExtract')
const { mergeConservativeRuntime } = require('./conservativeMemory')
const { conservativeMemoryEnabled, relationshipLearningEnabled } = require('./relationshipLearning')

let schemaReady = null

const EXTRACT_PROMPT = `Extract ONLY what the user explicitly said. Return JSON with keys:
people: string[] (names or roles they used, e.g. "my ex", "Jia Hui")
stage: string or null (relationship stage in their words)
timeline: string or null (timing they stated)
direction: string or null (how they said things have been going)
patterns: string[] (behaviour they described, not diagnoses)
contradictedKeys: string[] (optional keys this chat clearly contradicts, e.g. "situation:stage")

Never infer mental or physical health, diagnoses, sexual details, or anyone's inner life beyond the user's words.
If unsure, omit. JSON only.`

async function ensureLivingProfileSchema() {
  if (!schemaReady) {
    schemaReady = db
      .query(`
        CREATE TABLE IF NOT EXISTS user_living_profile (
          user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
          payload TEXT NOT NULL,
          updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
        )
      `)
      .catch((error) => {
        console.error('living_profile_schema_error', error?.message)
      })
  }
  return schemaReady
}

function serializeProfile(profile) {
  const faded = fadeAndCap(applyTombstones(profile || emptyProfile()))
  const { _rowUpdatedAt, ...rest } = faded
  void _rowUpdatedAt
  return encrypt(JSON.stringify(rest))
}

function deserializeProfile(stored) {
  const raw = decrypt(stored)
  if (!raw) return emptyProfile()
  try {
    const parsed = JSON.parse(raw)
    if (!parsed || typeof parsed !== 'object') return emptyProfile()
    return fadeAndCap({
      ...emptyProfile(),
      ...parsed,
      facts: Array.isArray(parsed.facts) ? parsed.facts : [],
      deletedKeys: Array.isArray(parsed.deletedKeys) ? parsed.deletedKeys : [],
      supersededKeys: Array.isArray(parsed.supersededKeys) ? parsed.supersededKeys : [],
    })
  } catch {
    return emptyProfile()
  }
}

async function loadLivingProfile(userId) {
  if (!userId) return null
  await ensureLivingProfileSchema()
  const result = await db.query(
    'SELECT payload, updated_at, updated_at::text AS updated_at_text FROM user_living_profile WHERE user_id = $1',
    [userId],
  )
  if (!result.rows[0]?.payload) return emptyProfile()
  const profile = deserializeProfile(result.rows[0].payload)
  profile._rowUpdatedAt = result.rows[0].updated_at_text
  return profile
}

async function saveLivingProfile(
  userId,
  profile,
  { expectedGeneration, conversationId = null, conversationFingerprint = null } = {},
) {
  if (!userId) return { wrote: false, reason: 'missing_user' }
  await ensureLivingProfileSchema()
  const client = await db.pool.connect()
  try {
    await client.query('BEGIN')
    await client.query('SELECT pg_advisory_xact_lock(hashtext($1::text), hashtext($2::text))', [
      String(userId),
      'living-profile',
    ])
    if (conversationId && conversationFingerprint) {
      const snap = await lockAndVerifyConversationFingerprint(
        client,
        userId,
        conversationId,
        conversationFingerprint,
      )
      if (!snap.ok) {
        await client.query('ROLLBACK')
        return { wrote: false, reason: snap.reason || 'conversation_changed' }
      }
    }
    if (expectedGeneration != null) {
      const gen = await client.query(
        `SELECT COALESCE(memory_generation, 0)::int AS memory_generation
         FROM users WHERE id = $1 FOR UPDATE`,
        [userId],
      )
      if (!gen.rows[0] || Number(gen.rows[0].memory_generation) !== Number(expectedGeneration)) {
        await client.query('ROLLBACK')
        return { wrote: false, reason: 'stale_generation' }
      }
    }
    const existing = await client.query(
      `SELECT payload, updated_at, updated_at::text AS updated_at_text
       FROM user_living_profile WHERE user_id = $1`,
      [userId],
    )
    const expected = profile?._rowUpdatedAt
    if (expected && !existing.rows[0]) {
      await client.query('ROLLBACK')
      return { wrote: false, reason: 'reset' }
    }
    if (expected && existing.rows[0]) {
      const same = await client.query(
        `SELECT 1 FROM user_living_profile
         WHERE user_id = $1 AND updated_at = $2::timestamptz`,
        [userId, expected],
      )
      if (!same.rows[0]) {
        await client.query('ROLLBACK')
        return { wrote: false, reason: 'conflict' }
      }
    }
    const current = existing.rows[0]?.payload
      ? deserializeProfile(existing.rows[0].payload)
      : emptyProfile()
    const merged = applyTombstones({
      ...emptyProfile(),
      ...profile,
      deletedKeys: unionDeletedKeys(current.deletedKeys, profile?.deletedKeys),
      supersededKeys: Array.isArray(profile?.supersededKeys)
        ? profile.supersededKeys
        : current.supersededKeys || [],
      facts: profile?.facts || [],
    })
    const { tombstoneBlocksKey } = require('./livingMemoryOps')
    merged.facts = (merged.facts || []).filter(
      (f) => !tombstoneBlocksKey(merged, f.category, f.key),
    )
    const payload = serializeProfile(merged)
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, clock_timestamp())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = clock_timestamp()`,
      [userId, payload],
    )
    await client.query('COMMIT')
    return { wrote: true, reason: null }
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

async function resetLivingProfile(userId) {
  if (!userId) return
  await ensureLivingProfileSchema()
  await bumpMemoryGeneration(userId)
  await db.query('DELETE FROM user_living_profile WHERE user_id = $1', [userId])
}

async function extractFactsFromTranscript(transcript, completeFn) {
  const text = String(transcript || '').trim().slice(0, 4000)
  if (!text) return {}
  const complete = typeof completeFn === 'function' ? completeFn : openaiChatComplete
  try {
    const raw = await complete({
      messages: [
        { role: 'system', content: EXTRACT_PROMPT },
        { role: 'user', content: text },
      ],
      temperature: 0.1,
    })
    const json = String(raw || '').replace(/^```json\s*|\s*```$/g, '')
    const parsed = JSON.parse(json)
    const extracted = parsed && typeof parsed === 'object' ? parsed : {}
    captureExtractedFacts(extracted)
    return extracted
  } catch {
    return {}
  }
}

function captureExtractedFacts(extracted) {
  const dest = String(process.env.PARLE_EXTRACT_CAPTURE_PATH || '').trim()
  if (!dest || process.env.PARLE_SYNTHETIC_LOCAL !== '1') return
  try {
    fs.appendFileSync(
      dest,
      `${JSON.stringify({ at: Date.now(), extracted })}\n`,
      'utf8',
    )
  } catch {
    /* eval-only capture */
  }
}

async function conversationStillWritable(userId, conversationId) {
  if (!conversationId) return true
  const row = await db.query(
    `SELECT status FROM conversations WHERE id = $1 AND user_id = $2`,
    [conversationId, userId],
  )
  return Boolean(row.rows[0] && row.rows[0].status !== 'deleted')
}

async function updateLivingProfileAfterSession(
  userId,
  {
    signals,
    transcript,
    hour,
    feedbackRows,
    extractRelationshipFacts = false,
    completeFn,
    conversationId = null,
    startMemoryGeneration = null,
    conversationFingerprint = null,
  } = {},
) {
  if (!userId) return null
  const startLife = await loadMemoryLifecycle(userId)
  if (!startLife || !startLife.personalisation_enabled) return null
  const startGen = startMemoryGeneration == null ? Number(startLife.memory_generation) : Number(startMemoryGeneration)
  if (Number(startLife.memory_generation) !== startGen) return null

  const startProfile = await loadLivingProfile(userId)
  const startRowAt = startProfile?._rowUpdatedAt || null
  const conservativeOn = conservativeMemoryEnabled()
  const allowExtractStart = Boolean(
    extractRelationshipFacts &&
      startLife.memory_enabled &&
      (conservativeOn || (require('./devRuntime').isProductionEnv() && relationshipLearningEnabled())),
  )
  let extracted = {}
  if (allowExtractStart && transcript) {
    if (conservativeOn) {
      extracted = await extractConservativeFacts({
        transcript,
        profile: startProfile,
        completeFn,
      })
    } else {
      extracted = await extractFactsFromTranscript(transcript, completeFn)
    }
  }

  for (let attempt = 0; attempt < 3; attempt += 1) {
    const life = await loadMemoryLifecycle(userId)
    if (!life || Number(life.memory_generation) !== startGen) return null
    if (conversationId && conversationFingerprint) {
      const snap = await conversationSnapshotUnchanged(userId, conversationId, conversationFingerprint)
      if (!snap.ok) return null
    } else if (conversationId) {
      const writable = await conversationStillWritable(userId, conversationId)
      if (!writable) return null
    }
    let profile = await loadLivingProfile(userId)
    if (startRowAt && !profile._rowUpdatedAt) return null
    const conservativeNow = conservativeMemoryEnabled()
    const allowExtractNow = Boolean(
      extractRelationshipFacts &&
        life.memory_enabled &&
        life.personalisation_enabled &&
        (conservativeNow || (require('./devRuntime').isProductionEnv() && relationshipLearningEnabled())),
    )
    const signalsSafe =
      conservativeNow || !relationshipLearningEnabled()
        ? { ...(signals || {}), repeat_sentiment_detected: false }
        : signals
    profile = mergeSessionSignals(profile, signalsSafe, hour)
    profile = mergeFeedbackSignals(profile, feedbackRows)
    if (allowExtractNow && transcript) {
      if (conservativeNow) {
        profile = mergeConservativeRuntime(profile, extracted).merged
      } else if (memoryOpsBEnabled()) {
        profile = mergeOptionB(profile, extracted).merged
      } else {
        profile = mergeExtractedFacts(profile, extracted)
      }
    }
    profile = applyTombstones(profile)
    const saved = await saveLivingProfile(userId, profile, {
      expectedGeneration: startGen,
      conversationId,
      conversationFingerprint,
    })
    if (saved.wrote) return profile
    if (saved.reason === 'conflict') continue
    return null
  }
  return null
}

async function getLivingProfileForUser(userId, { personalisationEnabled } = {}) {
  if (!userId) return null
  const enabled =
    typeof personalisationEnabled === 'boolean'
      ? personalisationEnabled
      : Boolean((await getUserSettings(userId)).personalisation_enabled)
  if (!enabled) return null
  try {
    return await loadLivingProfile(userId)
  } catch {
    return null
  }
}

async function getPublicLivingProfile(userId) {
  if (!userId) return { groups: [] }
  const profile = await loadLivingProfile(userId)
  return { groups: toPublicItems(profile || emptyProfile()) }
}

async function deleteLivingProfileFact(userId, factId) {
  if (!userId || !factId) return { groups: [] }
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const profile = await loadLivingProfile(userId)
    const next = applyTombstones(deleteFactById(profile || emptyProfile(), factId))
    const saved = await saveLivingProfile(userId, next)
    if (saved.wrote || saved.reason === 'reset') {
      return { groups: toPublicItems(next) }
    }
  }
  const latest = await loadLivingProfile(userId)
  return { groups: toPublicItems(latest || emptyProfile()) }
}

module.exports = {
  EXTRACT_PROMPT,
  ensureLivingProfileSchema,
  serializeProfile,
  deserializeProfile,
  loadLivingProfile,
  saveLivingProfile,
  resetLivingProfile,
  extractFactsFromTranscript,
  updateLivingProfileAfterSession,
  getLivingProfileForUser,
  getPublicLivingProfile,
  deleteLivingProfileFact,
  overlayPreferenceKnobs,
}

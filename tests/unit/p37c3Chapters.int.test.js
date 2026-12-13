const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

test('P3.7c.3 Chapters persist privately, isolate accounts, and delete media', async (t) => {
  const cluster = await startSyntheticCluster()
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-chapters-'))
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.CHAPTERS_MEDIA_ROOT = mediaRoot
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37c3-synthetic-jwt-secret'

  t.after(async () => {
    try {
      const db = require('../../lib/db')
      await db.pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
    fs.rmSync(mediaRoot, { recursive: true, force: true })
  })

  const db = require('../../lib/db')
  const chapters = require('../../lib/parle/chaptersDb')
  const store = require('../../lib/parle/chaptersMediaStore')
  const { encryptBytes, decryptBytes, isEncrypted } = require('../../lib/security/encryption')
  const passwordHash = await bcrypt.hash('TestPassword123!', 4)

  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c3a@parle.test', $1, 'c3a', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c3b@parle.test', $1, 'c3b', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]

  const recordedAt = '2026-12-13T04:11:00.000Z'
  const videoBytes = Buffer.from('synthetic-video-webm-bytes-not-a-camera')
  const audioBytes = Buffer.from('synthetic-audio-webm-bytes')

  const first = await chapters.createChapter(userA.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 61000,
    bytes: videoBytes,
    title: 'After the quiet',
    recordedAt,
    idempotencyKey: 'save-key-video-1',
  })
  assert.equal(first.title, 'After the quiet')
  assert.equal(first.mode, 'video')
  assert.equal(first.durationMs, 61000)
  assert.equal(first.byteSize, videoBytes.length)
  assert.equal(new Date(first.recordedAt).toISOString(), recordedAt)

  const duplicate = await chapters.createChapter(userA.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 61000,
    bytes: Buffer.from('should-not-replace'),
    title: 'ignored',
    recordedAt,
    idempotencyKey: 'save-key-video-1',
  })
  assert.equal(duplicate.id, first.id)

  const untitled = await chapters.createChapter(userA.id, {
    mode: 'audio',
    mime: 'audio/webm',
    durationMs: 4000,
    bytes: audioBytes,
    title: '',
    recordedAt: '2026-12-13T04:12:00.000Z',
    idempotencyKey: 'save-key-audio-1',
  })
  assert.equal(untitled.title, '')
  assert.equal(untitled.mode, 'audio')

  const listed = await chapters.listChapters(userA.id)
  assert.equal(listed.length, 2)

  const stored = await db.query('SELECT title_enc, object_key FROM parle_chapters WHERE id = $1', [first.id])
  assert.equal(isEncrypted(stored.rows[0].title_enc), true)
  assert.notEqual(stored.rows[0].title_enc, 'After the quiet')

  const disk = fs.readFileSync(path.join(mediaRoot, stored.rows[0].object_key))
  assert.ok(disk.subarray(0, 8).equals(Buffer.from('encb:v1:')))
  assert.equal(decryptBytes(disk).toString(), videoBytes.toString())
  assert.notEqual(disk.toString(), videoBytes.toString())

  const media = await chapters.readChapterMedia(userA.id, first.id)
  assert.equal(media.buffer.toString(), videoBytes.toString())

  const stolenMeta = await chapters.getChapterForUser(userB.id, first.id)
  assert.equal(stolenMeta, null)
  const stolenMedia = await chapters.readChapterMedia(userB.id, first.id)
  assert.equal(stolenMedia, null)

  const stolenDelete = await chapters.deleteChapter(userB.id, first.id)
  assert.equal(stolenDelete.ok, false)
  assert.equal((await chapters.listChapters(userA.id)).length, 2)

  const removed = await chapters.deleteChapter(userA.id, first.id)
  assert.equal(removed.ok, true)
  assert.equal(await store.chapterObjectExists(stored.rows[0].object_key), false)
  assert.equal((await chapters.listChapters(userA.id)).some((row) => row.id === first.id), false)
  assert.equal((await chapters.readChapterMedia(userA.id, first.id)), null)

  const leftoverKey = stored.rows[0].object_key
  fs.mkdirSync(path.dirname(path.join(mediaRoot, leftoverKey)), { recursive: true })
  fs.writeFileSync(path.join(mediaRoot, leftoverKey), encryptBytes(Buffer.from('orphan')))
  await chapters.purgeChaptersForUser(userA.id)
  assert.equal((await chapters.listChapters(userA.id)).length, 0)
  assert.equal(fs.existsSync(path.join(mediaRoot, String(userA.id))), false)

  const partPath = path.join(mediaRoot, 'abandoned.part')
  fs.writeFileSync(partPath, 'incomplete')
  const aged = new Date(Date.now() - 2 * 60 * 60 * 1000)
  fs.utimesSync(partPath, aged, aged)
  const swept = await store.sweepAbandonedUploads({ maxAgeMs: 60 * 60 * 1000 })
  assert.equal(swept >= 1, true)
  assert.equal(fs.existsSync(partPath), false)

  const payloadB = {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 3000,
    bytes: Buffer.from('b-video'),
    title: 'B',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'user-b-concurrent',
  }
  const [firstB, secondB] = await Promise.all([
    chapters.createChapter(userB.id, payloadB),
    chapters.createChapter(userB.id, payloadB),
  ])
  assert.equal(firstB.id, secondB.id)
  assert.equal((await chapters.listChapters(userB.id)).length, 1)

  await chapters.purgeChaptersForUser(userB.id)
  await db.query('DELETE FROM users WHERE id = $1', [userB.id])
  assert.equal(fs.existsSync(path.join(mediaRoot, String(userB.id))), false)
  assert.equal((await chapters.listChapters(userB.id)).length, 0)

  const { chaptersDurationAllowed, normalizeChapterMime } = require('../../lib/parle/chaptersLimits')
  assert.equal(chaptersDurationAllowed(5 * 60 * 1000), true)
  assert.equal(chaptersDurationAllowed(5 * 60 * 1000 + 5000), false)
  assert.equal(normalizeChapterMime('video/webm;codecs=vp8'), 'video/webm')
  assert.equal(normalizeChapterMime('application/zip'), '')
})

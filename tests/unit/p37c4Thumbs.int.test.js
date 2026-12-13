const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

test('P3.7c.4 thumbs are private, encrypted, and deleted with the chapter', async (t) => {
  const cluster = await startSyntheticCluster()
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-thumbs-'))
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.CHAPTERS_MEDIA_ROOT = mediaRoot
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37c4-synthetic-jwt-secret'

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
  const { decryptBytes } = require('../../lib/security/encryption')
  const passwordHash = await bcrypt.hash('TestPassword123!', 4)
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(24, 7)])

  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c4a@parle.test', $1, 'c4a', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]
  const userB = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c4b@parle.test', $1, 'c4b', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]

  const video = await chapters.createChapter(userA.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1200,
    bytes: Buffer.from('video-bytes'),
    title: 'Thumb check',
    recordedAt: '2026-12-13T05:00:00.000Z',
    idempotencyKey: 'thumb-video-1',
  })
  const listedBefore = await chapters.listChapters(userA.id)
  assert.equal(listedBefore[0].hasThumb, false)

  const saved = await chapters.saveChapterThumb(userA.id, video.id, jpeg, 'image/jpeg')
  assert.ok(saved.byteSize > 0)
  const listed = await chapters.listChapters(userA.id)
  assert.equal(listed[0].hasThumb, true)

  const disk = fs.readFileSync(path.join(mediaRoot, store.thumbKey(userA.id, video.id)))
  assert.ok(disk.subarray(0, 8).equals(Buffer.from('encb:v1:')))
  assert.equal(decryptBytes(disk).equals(jpeg), true)

  assert.equal(await chapters.readChapterThumb(userB.id, video.id), null)
  assert.equal(await chapters.saveChapterThumb(userB.id, video.id, jpeg, 'image/jpeg'), null)

  await chapters.deleteChapter(userA.id, video.id)
  assert.equal(await store.chapterObjectExists(store.thumbKey(userA.id, video.id)), false)
  assert.equal(await chapters.readChapterThumb(userA.id, video.id), null)

  const later = await chapters.createChapter(userA.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 900,
    bytes: Buffer.from('video-2'),
    title: '',
    recordedAt: '2026-10-02T05:00:00.000Z',
    idempotencyKey: 'thumb-video-2',
  })
  await chapters.saveChapterThumb(userA.id, later.id, jpeg, 'image/jpeg')
  await chapters.purgeChaptersForUser(userA.id)
  assert.equal(fs.existsSync(path.join(mediaRoot, String(userA.id))), false)
})

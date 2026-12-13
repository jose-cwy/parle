const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')

function webmStub(tag = 'ok') {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from(tag), Buffer.alloc(48, 9)])
}

test('P3.7c.5 quotas, orphans, restart persistence, and lifecycle races', async (t) => {
  process.env.CHAPTERS_MAX_PER_USER = '2'
  process.env.CHAPTERS_MAX_ACCOUNT_BYTES = String(400)
  const persistRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-p37c5-pg-'))
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-p37c5-media-'))
  let cluster = await startSyntheticCluster({ persistRoot, keepOnStop: true })
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.CHAPTERS_MEDIA_ROOT = mediaRoot
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37c5-synthetic-jwt-secret'

  t.after(async () => {
    try {
      const db = require('../../lib/db')
      await db.pool.end()
    } catch {
      /* ignore */
    }
    try {
      await cluster.stop()
    } catch {
      /* ignore */
    }
    fs.rmSync(persistRoot, { recursive: true, force: true })
    fs.rmSync(mediaRoot, { recursive: true, force: true })
  })

  let db = require('../../lib/db')
  let chapters = require('../../lib/parle/chaptersDb')
  const store = require('../../lib/parle/chaptersMediaStore')
  const { decryptBytes } = require('../../lib/security/encryption')
  const passwordHash = await bcrypt.hash('TestPassword123!', 4)
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(24, 7)])

  const userA = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c5a@parle.test', $1, 'c5a', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]
  const doomed = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ('p37c5gone@parle.test', $1, 'gone', TRUE, TRUE, FALSE, now())
       RETURNING id`,
      [passwordHash],
    )
  ).rows[0]

  const first = await chapters.createChapter(userA.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: webmStub('keep'),
    title: 'Survive restart',
    recordedAt: '2026-09-02T08:00:00.000Z',
    idempotencyKey: 'c5-keep-1',
  })
  await chapters.saveChapterThumb(userA.id, first.id, jpeg, 'image/jpeg')
  const toDelete = await chapters.createChapter(userA.id, {
    mode: 'audio',
    mime: 'audio/webm',
    durationMs: 900,
    bytes: webmStub('delete-me'),
    title: '',
    recordedAt: '2026-09-02T09:00:00.000Z',
    idempotencyKey: 'c5-del-1',
  })
  const removed = await chapters.deleteChapter(userA.id, toDelete.id)
  assert.equal(removed.ok, true)

  const raced = await Promise.allSettled([
    chapters.createChapter(userA.id, {
      mode: 'video',
      mime: 'video/webm',
      durationMs: 800,
      bytes: webmStub('race-a'),
      title: 'race a',
      recordedAt: '2026-09-03T10:00:00.000Z',
      idempotencyKey: 'c5-race-a',
    }),
    chapters.createChapter(userA.id, {
      mode: 'video',
      mime: 'video/webm',
      durationMs: 800,
      bytes: webmStub('race-b'),
      title: 'race b',
      recordedAt: '2026-09-03T11:00:00.000Z',
      idempotencyKey: 'c5-race-b',
    }),
  ])
  const quotaHits = raced.filter((row) => row.status === 'rejected' && row.reason?.statusCode === 429)
  const savedHits = raced.filter((row) => row.status === 'fulfilled')
  assert.equal(savedHits.length, 1)
  assert.equal(quotaHits.length, 1)
  const listed = await chapters.listChapters(userA.id)
  assert.equal(listed.length, 2)
  assert.equal(listed.some((row) => row.title === 'Survive restart'), true)

  const afterDeleteThumb = await chapters.saveChapterThumb(userA.id, toDelete.id, jpeg, 'image/jpeg')
  assert.equal(afterDeleteThumb, null)
  assert.equal(await store.chapterObjectExists(store.thumbKey(userA.id, toDelete.id)), false)

  await db.query('DELETE FROM users WHERE id = $1', [doomed.id])
  await assert.rejects(
    () => chapters.createChapter(doomed.id, {
      mode: 'audio',
      mime: 'audio/webm',
      durationMs: 700,
      bytes: webmStub('stale-account'),
      title: '',
      recordedAt: new Date().toISOString(),
      idempotencyKey: 'c5-stale',
    }),
    (error) => error.statusCode === 401 || error.code === '23503',
  )

  const orphanKey = `${userA.id}/00000000-0000-4000-8000-000000000099.enc`
  await store.putChapterObject(userA.id, '00000000-0000-4000-8000-000000000099', webmStub('orphan'))
  const partPath = path.join(mediaRoot, `${userA.id}/abandoned.enc.part`)
  await fs.promises.mkdir(path.dirname(partPath), { recursive: true })
  await fs.promises.writeFile(partPath, 'partial')
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
  fs.utimesSync(path.join(mediaRoot, orphanKey), old, old)
  fs.utimesSync(partPath, old, old)
  const recovered = await chapters.recoverOrphanedChapterMedia({ orphans: { minAgeMs: 0 }, abandoned: { maxAgeMs: 0 } })
  assert.ok((recovered.objectsRemoved || 0) + (recovered.partsRemoved || 0) >= 1)
  assert.equal(await store.chapterObjectExists(orphanKey), false)
  assert.equal(fs.existsSync(partPath), false)
  assert.equal(await store.chapterObjectExists(`${userA.id}/${first.id}.enc`), true)

  await db.pool.end()
  await cluster.stop()
  cluster = await startSyntheticCluster({ persistRoot, keepOnStop: true })
  process.env.DATABASE_URL = cluster.url
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  delete require.cache[require.resolve('../../lib/db')]
  delete require.cache[require.resolve('../../lib/parle/chaptersDb')]
  db = require('../../lib/db')
  chapters = require('../../lib/parle/chaptersDb')
  const afterRestart = await chapters.listChapters(userA.id)
  assert.equal(afterRestart.length, 2)
  assert.equal(afterRestart.filter((row) => row.title === 'Survive restart').length, 1)
  assert.equal(afterRestart.some((row) => row.id === toDelete.id), false)
  const media = await chapters.readChapterMedia(userA.id, first.id)
  assert.ok(media.buffer.equals(webmStub('keep')))
  const thumb = await chapters.readChapterThumb(userA.id, first.id)
  assert.ok(thumb.buffer.equals(jpeg))
  const stored = await fs.promises.readFile(path.join(mediaRoot, `${userA.id}/${first.id}.enc`))
  assert.match(stored.toString('utf8').slice(0, 8), /encb:v1/)
  decryptBytes(stored)

  assert.equal(chapters.runtimeSchemaAllowed(), true)
  const prev = process.env.PARLE_SYNTHETIC_LOCAL
  const allow = process.env.CHAPTERS_ALLOW_RUNTIME_SCHEMA
  process.env.PARLE_SYNTHETIC_LOCAL = ''
  process.env.CHAPTERS_ALLOW_RUNTIME_SCHEMA = ''
  delete require.cache[require.resolve('../../lib/parle/chaptersDb')]
  const prodMode = require('../../lib/parle/chaptersDb')
  assert.equal(prodMode.runtimeSchemaAllowed(), false)
  process.env.PARLE_SYNTHETIC_LOCAL = prev
  process.env.CHAPTERS_ALLOW_RUNTIME_SCHEMA = allow
})

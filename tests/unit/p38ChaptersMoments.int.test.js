const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')
const { buildWebm } = require('../../lib/parle/chaptersTestWebm')

test('P3.8 thumbnail deletion failure, probe states, and concurrent Moments', async (t) => {
  const cluster = await startSyntheticCluster()
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-p38-media-'))
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.CHAPTERS_MEDIA_ROOT = mediaRoot
  process.env.PARLE_V2_WRITES = '1'
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p38-chapters-jwt'

  t.after(async () => {
    try {
      await require('../../lib/db').pool.end()
    } catch {
      /* ignore */
    }
    await cluster.stop()
    fs.rmSync(mediaRoot, { recursive: true, force: true })
  })

  const db = require('../../lib/db')
  const chapters = require('../../lib/parle/chaptersDb')
  const store = require('../../lib/parle/chaptersMediaStore')
  const moments = require('../../lib/parle/momentsDb')
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(24, 7)])
  const password = await bcrypt.hash('p38-pass', 4)
  const user = (
    await db.query(
      `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
       VALUES ($1, $2, 'p38c', TRUE, TRUE, FALSE, now()) RETURNING id`,
      [`p38-ch-${Date.now()}@parle.test`, password],
    )
  ).rows[0]

  const saved = await chapters.createChapter(user.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1500, tracks: 'video' }),
    title: 'thumb-fail',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'p38-thumb-fail',
  })
  await chapters.saveChapterThumb(user.id, saved.id, jpeg, 'image/jpeg')
  const originalDelete = store.deleteChapterObject
  store.deleteChapterObject = async (key) => {
    if (String(key || '').includes('.thumb.enc')) {
      throw Object.assign(new Error('injected_thumb_fail'), { code: 'EACCES' })
    }
    return originalDelete(key)
  }
  const failed = await chapters.deleteChapter(user.id, saved.id)
  assert.equal(failed.ok, false)
  assert.equal(failed.reason, 'thumb')
  store.deleteChapterObject = originalDelete
  const stillRow = await chapters.getChapterForUser(user.id, saved.id)
  assert.ok(stillRow)
  const retried = await chapters.deleteChapter(user.id, saved.id)
  assert.equal(retried.ok, true)

  const keep = await chapters.createChapter(user.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1500 }),
    title: 'keep',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'p38-keep',
  })
  const originalProbe = store.probeChapterObject
  store.probeChapterObject = async (key) => {
    if (String(key).includes(keep.id)) return { state: 'unavailable', confirmed: false, code: 'EACCES' }
    return originalProbe(key)
  }
  const listed = await chapters.listChapters(user.id)
  const keepRow = listed.find((row) => row.id === keep.id)
  assert.equal(keepRow.playable, true)
  assert.equal(keepRow.availability, 'unavailable')
  store.probeChapterObject = originalProbe

  const convo = (
    await db.query(
      `INSERT INTO conversations (user_id, mode_id, origin, status, last_message_at)
       VALUES ($1, 'cross', 'live', 'active', now()) RETURNING id`,
      [user.id],
    )
  ).rows[0].id
  const text = 'A private sentence worth keeping.'
  const [a, b] = await Promise.all([
    moments.createMoment(user.id, { text, conversationId: convo, source: 'response' }),
    moments.createMoment(user.id, { text, conversationId: convo, source: 'response' }),
  ])
  assert.equal(a.id, b.id)
  const listedMoments = await moments.listMoments(user.id)
  assert.equal(listedMoments.filter((row) => row.text === text).length, 1)
})

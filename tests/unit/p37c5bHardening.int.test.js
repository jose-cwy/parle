process.env.CHAPTERS_MAX_BYTES = '4096'
process.env.CHAPTERS_MAX_PER_USER = '20'
process.env.CHAPTERS_MAX_ACCOUNT_BYTES = String(10 * 1024 * 1024)

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const bcrypt = require('bcryptjs')
const { startSyntheticCluster } = require('../helpers/syntheticLocalDb')
const { buildWebm } = require('../../lib/parle/chaptersTestWebm')

test('P3.7c.5b upload boundary, recovery, and account-deletion concurrency', async (t) => {
  const cluster = await startSyntheticCluster()
  const mediaRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-c5b-media-'))
  process.env.DATABASE_URL = cluster.url
  process.env.REHEARSAL_DATABASE_URL = ''
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  process.env.PARLE_V2_WRITES = '1'
  process.env.DATA_ENCRYPTION_KEY = cluster.key
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_V2_SKIP_DAILY = '1'
  process.env.CHAPTERS_MEDIA_ROOT = mediaRoot
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'p37c5b-synthetic-jwt-secret'
  process.env.APP_URL = 'http://127.0.0.1:9'

  t.after(async () => {
    try {
      await api.close()
    } catch {
      /* ignore */
    }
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
  const { startChaptersApiServer, sessionCookie, request } = require('../helpers/chaptersApiServer')
  const api = await startChaptersApiServer()
  process.env.APP_URL = api.origin
  const passwordHash = await bcrypt.hash('TestPassword123!', 4)
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Buffer.alloc(24, 7)])

  async function insertUser(email) {
    return (
      await db.query(
        `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
         VALUES ($1, $2, $3, TRUE, TRUE, FALSE, now())
         RETURNING id, email`,
        [email, passwordHash, email.split('@')[0]],
      )
    ).rows[0]
  }

  const user = await insertUser('p37c5b-api@parle.test')
  const cookie = sessionCookie(user.id, user.email)
  const headers = {
    cookie,
    'content-type': 'video/webm',
    'x-parle-chapter-mode': 'video',
    'x-parle-chapter-mime': 'video/webm',
    'x-parle-duration-ms': '999',
    'x-parle-recorded-at': new Date().toISOString(),
  }

  const below = buildWebm({ durationMs: 1500 })
  assert.ok(below.length < 4096)
  const saved = await request(api.origin, '/api/chapters', {
    method: 'POST',
    headers: { ...headers, 'x-parle-idempotency-key': 'c5b-ok-1' },
    body: below,
  })
  assert.equal(saved.status, 201, saved.text)
  assert.ok(saved.json().durationMs >= 1400)
  assert.notEqual(saved.json().durationMs, 999)
  const beforeCount = (await chapters.listChapters(user.id)).length

  const over = buildWebm({ durationMs: 1600, extraBytes: 5000 })
  assert.ok(over.length > 4096)
  const oversized = await request(api.origin, '/api/chapters', {
    method: 'POST',
    headers: { ...headers, 'x-parle-idempotency-key': 'c5b-over-1', 'content-length': String(over.length) },
    body: over,
  })
  assert.equal(oversized.status, 413, oversized.text)
  assert.equal((await chapters.listChapters(user.id)).length, beforeCount)

  const chunked = await new Promise((resolve, reject) => {
    const url = new URL('/api/chapters', api.origin)
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        origin: api.origin,
        host: url.host,
        cookie,
        'content-type': 'video/webm',
        'transfer-encoding': 'chunked',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': 'c5b-chunked-over',
      },
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
    })
    req.on('error', reject)
    req.write(over)
    req.end()
  })
  assert.equal(chunked.status, 413, chunked.text)

  const interrupted = await new Promise((resolve) => {
    const url = new URL('/api/chapters', api.origin)
    const req = http.request({
      hostname: url.hostname,
      port: url.port,
      path: url.pathname,
      method: 'POST',
      headers: {
        origin: api.origin,
        host: url.host,
        cookie,
        'content-type': 'video/webm',
        'content-length': '3000',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': 'c5b-interrupt',
      },
    }, (res) => {
      const chunks = []
      res.on('data', (c) => chunks.push(c))
      res.on('end', () => resolve({ status: res.statusCode, text: Buffer.concat(chunks).toString() }))
    })
    req.on('error', () => resolve({ status: 0, text: 'reset' }))
    req.write(Buffer.alloc(80, 3))
    setTimeout(() => req.destroy(), 30)
  })
  assert.ok([0, 400, 500].includes(interrupted.status) || interrupted.text === 'reset')
  assert.equal((await chapters.listChapters(user.id)).length, beforeCount)

  const afterInvalid = await request(api.origin, '/api/chapters', {
    method: 'POST',
    headers: { ...headers, 'x-parle-idempotency-key': 'c5b-after-invalid' },
    body: buildWebm({ durationMs: 1700 }),
  })
  assert.equal(afterInvalid.status, 201, afterInvalid.text)

  const overLong = await request(api.origin, '/api/chapters', {
    method: 'POST',
    headers: { ...headers, 'x-parle-duration-ms': '1000', 'x-parle-idempotency-key': 'c5b-long-spoof' },
    body: buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: false }),
  })
  assert.equal(overLong.status, 400, overLong.text)
  assert.match(overLong.text, /five-minute/)
  assert.equal((await chapters.listChapters(user.id)).length, beforeCount + 1)

  const dangling = await chapters.createChapter(user.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1500 }),
    title: 'dangling',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'c5b-dangling',
  })
  fs.unlinkSync(path.join(mediaRoot, `${user.id}/${dangling.id}.enc`))
  const listed = await chapters.listChapters(user.id)
  const broken = listed.find((row) => row.id === dangling.id)
  assert.equal(broken.playable, false)
  assert.equal(broken.availability, 'missing')
  const retryDelete = await chapters.deleteChapter(user.id, dangling.id)
  assert.equal(retryDelete.ok, true)
  assert.equal((await chapters.listChapters(user.id)).some((row) => row.id === dangling.id), false)

  const keep = await chapters.createChapter(user.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1500 }),
    title: 'keep-valid',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'c5b-keep',
  })
  await chapters.saveChapterThumb(user.id, keep.id, jpeg, 'image/jpeg')
  const orphanKey = `${user.id}/aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa.enc`
  await store.putChapterObject(user.id, 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', buildWebm({ durationMs: 900 }))
  const old = new Date(Date.now() - 2 * 60 * 60 * 1000)
  fs.utimesSync(path.join(mediaRoot, orphanKey), old, old)
  const recovered = await chapters.recoverOrphanedChapterMedia({ orphans: { minAgeMs: 0 } })
  assert.ok(recovered.objectsRemoved >= 1)
  assert.equal(await store.chapterObjectExists(orphanKey), false)
  assert.equal(await store.chapterObjectExists(`${user.id}/${keep.id}.enc`), true)

  const doomed = await insertUser('p37c5b-gone@parle.test')
  const racingSave = chapters.createChapter(doomed.id, {
    mode: 'audio',
    mime: 'audio/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1500 }),
    title: 'race-save',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'c5b-race-save',
  })
  const racingThumbUser = await chapters.createChapter(doomed.id, {
    mode: 'video',
    mime: 'video/webm',
    durationMs: 1500,
    bytes: buildWebm({ durationMs: 1600 }),
    title: 'thumb-parent',
    recordedAt: new Date().toISOString(),
    idempotencyKey: 'c5b-thumb-parent',
  })
  const racingThumb = chapters.saveChapterThumb(doomed.id, racingThumbUser.id, jpeg, 'image/jpeg')
  const purge = chapters.purgeChaptersForUser(doomed.id, { deleteUser: true })
  const settled = await Promise.allSettled([racingSave, racingThumb, purge])
  assert.equal(settled[2].status, 'fulfilled')
  const goneUser = await db.query('SELECT 1 FROM users WHERE id = $1', [doomed.id])
  assert.equal(goneUser.rows.length, 0)
  const leftover = fs.existsSync(path.join(mediaRoot, doomed.id))
    ? fs.readdirSync(path.join(mediaRoot, doomed.id))
    : []
  assert.equal(leftover.filter((name) => name.endsWith('.enc')).length, 0)
  const stale = await request(api.origin, '/api/chapters', {
    method: 'POST',
    headers: {
      cookie: sessionCookie(doomed.id, doomed.email),
      'content-type': 'audio/webm',
      'x-parle-chapter-mode': 'audio',
      'x-parle-chapter-mime': 'audio/webm',
      'x-parle-recorded-at': new Date().toISOString(),
      'x-parle-idempotency-key': 'c5b-stale-session',
    },
    body: buildWebm({ durationMs: 1500 }),
  })
  assert.ok([401, 403].includes(stale.status), stale.text)

  const failUser = await insertUser('p37c5b-partial@parle.test')
  const originalRm = store.deleteChapterObjectsForUser
  store.deleteChapterObjectsForUser = async () => {
    throw Object.assign(new Error('injected_purge_fail'), { code: 'EACCES' })
  }
  await assert.rejects(() => chapters.purgeChaptersForUser(failUser.id, { deleteUser: true }))
  store.deleteChapterObjectsForUser = originalRm
  const stillUser = await db.query('SELECT 1 FROM users WHERE id = $1', [failUser.id])
  assert.equal(stillUser.rows.length, 1)
  await chapters.purgeChaptersForUser(failUser.id, { deleteUser: true })
  assert.equal((await db.query('SELECT 1 FROM users WHERE id = $1', [failUser.id])).rows.length, 0)

  const files = fs.existsSync(mediaRoot) ? fs.readdirSync(mediaRoot, { recursive: true }) : []
  assert.ok(!String(files).includes('.part'))
})

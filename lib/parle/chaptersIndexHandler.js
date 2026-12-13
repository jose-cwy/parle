const { runApiPipeline } = require('../security/pipeline')
const { mapEncryptionError } = require('../security/encryption')
const {
  CHAPTERS_MAX_BYTES,
  normalizeChapterMime,
} = require('./chaptersLimits')
const { createChapter, listChapters } = require('./chaptersDb')
const { inspectChapterMedia } = require('./chaptersMediaValidate')
const { readRawBody } = require('./chaptersUpload')

function header(req, name) {
  const value = req.headers[name.toLowerCase()]
  return Array.isArray(value) ? value[0] : value
}

async function handleChaptersIndex(req, res) {
  const guard = await runApiPipeline(req, res, {
    requireAuth: true,
    tier: req.method === 'POST' ? 'chaptersSave' : 'default',
  })
  if (guard.handled) return
  const userId = guard.payload.id

  try {
    if (req.method === 'GET') {
      const rows = await listChapters(userId)
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(200).json(rows)
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).end()
    }

    const mode = String(header(req, 'x-parle-chapter-mode') || '').trim()
    if (mode !== 'video' && mode !== 'audio') {
      return res.status(400).json({ error: 'Choose video or audio before saving.' })
    }
    const mime = normalizeChapterMime(header(req, 'x-parle-chapter-mime') || req.headers['content-type'])
    if (!mime) {
      return res.status(400).json({ error: 'This recording format cannot be saved.' })
    }
    if (mode === 'audio' && mime.startsWith('video/')) {
      return res.status(400).json({ error: 'Audio-only chapters cannot include video.' })
    }
    if (mode === 'video' && mime.startsWith('audio/')) {
      return res.status(400).json({ error: 'Video chapters need a video recording.' })
    }

    const recordedAtRaw = String(header(req, 'x-parle-recorded-at') || '').trim()
    const recordedAt = new Date(recordedAtRaw)
    if (!recordedAtRaw || Number.isNaN(recordedAt.getTime())) {
      return res.status(400).json({ error: 'This recording is missing its capture time.' })
    }

    let title = String(header(req, 'x-parle-title') || '')
    try {
      title = decodeURIComponent(title)
    } catch {
      /* keep raw */
    }
    const idempotencyKey = String(header(req, 'x-parle-idempotency-key') || '').trim() || null
    if (idempotencyKey && !/^[a-zA-Z0-9:_-]{8,80}$/.test(idempotencyKey)) {
      return res.status(400).json({ error: 'Save could not be confirmed. Try again.' })
    }

    const bytes = await readRawBody(req, CHAPTERS_MAX_BYTES)
    if (!bytes.length) {
      return res.status(400).json({ error: 'Nothing was received to save.' })
    }
    const inspected = inspectChapterMedia(bytes, { mime })
    if (!inspected.ok) {
      return res.status(inspected.statusCode || 400).json({ error: inspected.error })
    }

    const saved = await createChapter(userId, {
      mode,
      mime,
      durationMs: inspected.durationMs,
      bytes,
      title,
      recordedAt: recordedAt.toISOString(),
      idempotencyKey,
    })
    return res.status(201).json(saved)
  } catch (error) {
    if (error?.statusCode === 413 || error?.message === 'too_large') {
      return res.status(413).json({ error: 'This recording is too large to save.' })
    }
    if (error?.statusCode && error.body) {
      return res.status(error.statusCode).json(error.body)
    }
    const encryptionError = mapEncryptionError(error)
    if (encryptionError) {
      return res.status(503).json({ error: 'Private storage is not configured.' })
    }
    if (error?.code === '42P01') {
      return res.status(500).json({ error: 'Chapters storage is not ready on this database.' })
    }
    return res.status(500).json({ error: 'Could not save this chapter. It is still on this device if you want to try again.' })
  }
}

module.exports = { handleChaptersIndex }

import { runApiPipeline } from '../../../../lib/security/pipeline'
import {
  CHAPTERS_THUMB_MAX_BYTES,
  normalizeThumbMime,
  thumbLooksValid,
} from '../../../../lib/parle/chaptersLimits'
import { readChapterThumb, saveChapterThumb } from '../../../../lib/parle/chaptersDb'
import { readRawBody } from '../../../../lib/parle/chaptersUpload'

export const config = {
  api: {
    bodyParser: false,
    sizeLimit: '1mb',
  },
}

function sniffThumbType(buffer) {
  if (thumbLooksValid(buffer, 'image/jpeg')) return 'image/jpeg'
  if (thumbLooksValid(buffer, 'image/png')) return 'image/png'
  if (thumbLooksValid(buffer, 'image/webp')) return 'image/webp'
  return 'image/jpeg'
}

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, {
    requireAuth: true,
    tier: req.method === 'POST' ? 'chaptersSave' : 'default',
  })
  if (guard.handled) return
  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id
  if (!id) return res.status(400).json({ error: 'Missing chapter.' })

  try {
    if (req.method === 'GET') {
      const thumb = await readChapterThumb(guard.payload.id, id)
      if (!thumb) return res.status(404).json({ error: 'Not found' })
      res.setHeader('Content-Type', sniffThumbType(thumb.buffer))
      res.setHeader('Content-Length', String(thumb.buffer.length))
      res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate')
      res.setHeader('X-Content-Type-Options', 'nosniff')
      res.setHeader('Content-Disposition', 'inline')
      return res.status(200).send(thumb.buffer)
    }

    if (req.method !== 'POST') {
      res.setHeader('Allow', 'GET, POST')
      return res.status(405).end()
    }

    const mime = normalizeThumbMime(req.headers['content-type'])
    if (!mime) {
      return res.status(400).json({ error: 'This still cannot be saved.' })
    }
    const bytes = await readRawBody(req, CHAPTERS_THUMB_MAX_BYTES)
    if (!thumbLooksValid(bytes, mime)) {
      return res.status(400).json({ error: 'This still cannot be saved.' })
    }
    const saved = await saveChapterThumb(guard.payload.id, id, bytes, mime)
    if (!saved) return res.status(404).json({ error: 'Not found' })
    return res.status(201).json({ ok: true, byteSize: saved.byteSize })
  } catch (error) {
    if (error?.statusCode === 413 || error?.message === 'too_large') {
      return res.status(413).json({ error: 'This still is too large.' })
    }
    if (error?.statusCode && error.body) {
      return res.status(error.statusCode).json(error.body)
    }
    return res.status(500).json({ error: 'This still could not be saved.' })
  }
}

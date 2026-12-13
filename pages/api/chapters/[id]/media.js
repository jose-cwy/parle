import { runApiPipeline } from '../../../../lib/security/pipeline'
import { readChapterMedia } from '../../../../lib/parle/chaptersDb'

export const config = {
  api: {
    responseLimit: '80mb',
  },
}

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  if (req.method !== 'GET') {
    res.setHeader('Allow', 'GET')
    return res.status(405).end()
  }

  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id
  if (!id) return res.status(400).json({ error: 'Missing chapter.' })

  try {
    const media = await readChapterMedia(guard.payload.id, id)
    if (!media || media.missing || !media.buffer) {
      return res.status(404).json({ error: 'Not found' })
    }
    res.setHeader('Content-Type', media.row.mime)
    res.setHeader('Content-Length', String(media.buffer.length))
    res.setHeader('Cache-Control', 'private, no-store, no-cache, must-revalidate')
    res.setHeader('X-Content-Type-Options', 'nosniff')
    res.setHeader('Content-Disposition', 'inline')
    return res.status(200).send(media.buffer)
  } catch (error) {
    if (error?.statusCode === 503) {
      return res.status(503).json(error.body || { error: 'This chapter could not be opened right now. Try again.' })
    }
    return res.status(404).json({ error: 'Not found' })
  }
}

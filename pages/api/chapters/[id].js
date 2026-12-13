import { runApiPipeline } from '../../../lib/security/pipeline'
import { deleteChapter, getChapterForUser, publicChapter } from '../../../lib/parle/chaptersDb'
import { chapterObjectExists } from '../../../lib/parle/chaptersMediaStore'

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  const userId = guard.payload.id
  const id = Array.isArray(req.query.id) ? req.query.id[0] : req.query.id
  if (!id) return res.status(400).json({ error: 'Missing chapter.' })

  try {
    if (req.method === 'GET') {
      const row = await getChapterForUser(userId, id)
      if (!row) return res.status(404).json({ error: 'Not found' })
      const playable = await chapterObjectExists(row.object_key)
      res.setHeader('Cache-Control', 'private, no-store')
      return res.status(200).json(publicChapter(row, { playable }))
    }

    if (req.method === 'DELETE') {
      const result = await deleteChapter(userId, id)
      if (!result.ok && result.reason === 'missing') {
        return res.status(404).json({ error: 'Not found' })
      }
      if (!result.ok) {
        return res.status(500).json({ error: 'This chapter could not be fully removed. Try again.' })
      }
      return res.status(200).json({ ok: true })
    }

    res.setHeader('Allow', 'GET, DELETE')
    return res.status(405).end()
  } catch {
    return res.status(500).json({ error: 'Could not update this chapter.' })
  }
}

const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { deleteMoment } = require('../../../lib/parle/momentsDb')

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chatRead' })
  if (guard.handled) return
  if (req.method !== 'DELETE') return res.status(405).end()

  try {
    const ok = await deleteMoment(guard.payload.id, req.query.id)
    if (!ok) return res.status(404).json({ error: 'not_found' })
    return res.status(200).json({ ok: true })
  } catch (error) {
    return handleApiError(res, error, 'moments_delete')
  }
}

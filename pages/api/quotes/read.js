import { runApiPipeline } from '../../../lib/security/pipeline'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()
  const guard = await runApiPipeline(req, res, { requireAuth: true, deprecated: '/api/quotes/read' })
  if (guard.handled) return

  return res.status(410).json({
    error: 'gone',
    code: 'DEPRECATED_QUOTES_READ',
    deprecated: '/api/quotes/read',
  })
}

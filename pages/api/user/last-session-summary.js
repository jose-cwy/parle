import { runApiPipeline } from '../../../lib/security/pipeline'
import {
  getLastSessionSummary,
  clearLastSessionSummary,
} from '../../../lib/parle/preferences'

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'settings' })
  if (guard.handled) return
  const payload = guard.payload

  try {
    if (req.method === 'GET') {
      const data = await getLastSessionSummary(payload.id)
      return res.status(200).json(data)
    }
    if (req.method === 'DELETE') {
      const data = await clearLastSessionSummary(payload.id)
      return res.status(200).json(data)
    }
  } catch (error) {
    if (error?.code === '42703' || error?.code === '42P01') {
      return res.status(200).json({ summary: null, hasSummary: false })
    }
    console.error('last_session_summary_error', error)
    return res.status(500).json({ error: 'Unable to update last-session note' })
  }

  return res.status(405).end()
}

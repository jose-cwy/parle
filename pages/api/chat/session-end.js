import { runApiPipeline } from '../../../lib/security/pipeline'
import {
  createSessionEndBudget,
  runSessionEnd,
} from '../../../lib/parle/sessionEndMemory'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chat' })
  if (guard.handled) return
  const payload = guard.payload

  const { sessionId } = req.body || {}
  if (!sessionId) return res.status(400).json({ error: 'Missing sessionId' })

  try {
    const budget = createSessionEndBudget()
    const result = await runSessionEnd({
      userId: payload.id,
      body: req.body || {},
      budget,
    })
    return res.status(200).json({
      ok: true,
      skipped: result?.skipped || null,
    })
  } catch (error) {
    if (error?.statusCode === 400) {
      return res.status(400).json({ error: error.message || 'Invalid request' })
    }
    console.error('session_end_error', error)
    return res.status(500).json({ error: 'Unable to end session' })
  }
}

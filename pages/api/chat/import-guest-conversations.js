import { persistGuestConversationsImport } from '../../../lib/parle/guestImport'
import { runApiPipeline, handleApiError } from '../../../lib/security/pipeline'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chat' })
  if (guard.handled) return

  try {
    const result = await persistGuestConversationsImport(guard.payload.id, {
      consent: req.body?.consent === true,
      conversations: req.body?.conversations,
      moments: req.body?.moments,
      testFail: req.body?.testFail,
    })
    return res.status(result.ok ? 200 : 207).json(result)
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json(error.body || { error: 'Error' })
    }
    return handleApiError(res, error, 'chat_import_guest_conversations')
  }
}

const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { countMomentsForConversation } = require('../../../lib/parle/momentsDb')

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chatRead' })
  if (guard.handled) return
  if (req.method !== 'GET') return res.status(405).end()
  try {
    const count = await countMomentsForConversation(guard.payload.id, req.query.conversationId)
    return res.status(200).json({ count })
  } catch (error) {
    return handleApiError(res, error, 'moments_count')
  }
}

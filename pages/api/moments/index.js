const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { assertEncryptionConfigured, mapEncryptionError } = require('../../../lib/security/encryption')
const { listMoments, createMoment } = require('../../../lib/parle/momentsDb')

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chatRead' })
  if (guard.handled) return

  try {
    assertEncryptionConfigured()
    if (req.method === 'GET') {
      const moments = await listMoments(guard.payload.id)
      return res.status(200).json({ moments })
    }
    if (req.method === 'POST') {
      const moment = await createMoment(guard.payload.id, {
        text: req.body?.text,
        conversationId: req.body?.conversationId,
        source: req.body?.source,
      })
      return res.status(201).json({ moment })
    }
    return res.status(405).end()
  } catch (error) {
    const encryptionError = mapEncryptionError(error)
    if (encryptionError) return res.status(503).json({ error: encryptionError })
    if (error?.statusCode) return res.status(error.statusCode).json(error.body || { error: 'Error' })
    return handleApiError(res, error, 'moments')
  }
}

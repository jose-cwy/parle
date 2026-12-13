const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { publicVoiceStatus } = require('../../../lib/parle/voiceTranscribeConfig')

async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  const guard = await runApiPipeline(req, res, { deferRateLimit: true })
  if (guard.handled) return
  try {
    return res.status(200).json(
      publicVoiceStatus({
        authed: Boolean(guard.payload?.id),
        email: guard.payload?.email,
      }),
    )
  } catch (error) {
    return handleApiError(res, error, 'voice_status')
  }
}

module.exports = handler
module.exports.default = handler

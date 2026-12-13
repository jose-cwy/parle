const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { checkRateLimit, sendRateLimitResponse } = require('../../../lib/rateLimiter')
const { isVoiceTranscribeAllowed } = require('../../../lib/parle/voiceTranscribeConfig')
const { decodeAudioPayload, transcribeAudioBuffer } = require('../../../lib/parle/voiceTranscribe')
const { takeVoiceUsage } = require('../../../lib/parle/voiceUsage')

function usageMessage(reason) {
  if (reason === 'daily_seconds' || reason === 'daily_requests') {
    return 'Voice transcription limit reached for today. You can still use browser transcription.'
  }
  if (reason === 'rate_limited') return 'Too many transcription requests. Please wait a moment.'
  if (reason === 'audio_too_large' || reason === 'audio_too_long') {
    return 'That recording is too long to transcribe. Try a shorter message.'
  }
  return 'Could not transcribe just then. Your words so far are still here.'
}

async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { deferRateLimit: true })
  if (guard.handled) return

  const authed = Boolean(guard.payload?.id)
  const access = isVoiceTranscribeAllowed({ authed, email: guard.payload?.email })
  if (!access.ok) {
    return res.status(403).json({ error: 'disabled', message: usageMessage('disabled') })
  }

  const rate = checkRateLimit(req, { tier: 'voiceTranscribe', userId: guard.payload?.id })
  if (!rate.allowed) return sendRateLimitResponse(res, rate.cfg)

  try {
    const { audio, mimeType, durationMs } = req.body || {}
    let buffer
    try {
      buffer = decodeAudioPayload(audio)
    } catch {
      return res.status(400).json({ error: 'invalid_audio' })
    }

    const seconds = Math.max(1, Math.ceil(Number(durationMs || 0) / 1000) || 1)
    if (seconds > access.cfg.maxSeconds || buffer.length > access.cfg.maxBytes) {
      return res.status(413).json({ error: 'audio_too_large', message: usageMessage('audio_too_large') })
    }

    const usageKey = guard.payload?.id || `ip:${req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown'}`
    const usage = takeVoiceUsage(usageKey, seconds, access.cfg)
    if (!usage.ok) {
      return res.status(429).json({ error: usage.reason, message: usageMessage(usage.reason) })
    }

    const result = await transcribeAudioBuffer(buffer, { mimeType, durationMs })
    return res.status(200).json({
      text: result.text,
      seconds: result.seconds,
      provider: result.model,
    })
  } catch (error) {
    const code = error?.code || 'transcribe_failed'
    if (code === 'missing_api_key' || code === 'empty_audio' || code === 'audio_too_large' || code === 'audio_too_long') {
      return res.status(400).json({ error: code, message: usageMessage(code) })
    }
    console.error('voice_transcribe_error', { code, status: error?.status || 0 })
    return handleApiError(res, error, 'voice_transcribe')
  }
}

handler.config = {
  api: {
    bodyParser: {
      sizeLimit: '8mb',
    },
  },
}

module.exports = handler
module.exports.default = handler
module.exports.config = handler.config

const { readVoiceTranscribeConfig } = require('./voiceTranscribeConfig')

const CONTEXT_PROMPT =
  'Conversational emotional-support chat. Transcribe exactly what was spoken, including Singlish, mixed languages, fillers, and informal phrasing. Do not paraphrase, summarise, correct grammar, or add words that were not spoken.'

const KEYWORDS = ['lah', 'leh', 'lor', 'sia', 'hor', 'meh', 'can', 'cannot', 'parlé']
const LANGUAGES = ['en', 'zh', 'ms']

function decodeAudioPayload(audio) {
  const raw = String(audio || '')
  const comma = raw.indexOf(',')
  const encoded = raw.startsWith('data:') && comma >= 0 ? raw.slice(comma + 1) : raw
  const buffer = Buffer.from(encoded, 'base64')
  return buffer
}

function extensionForMime(mimeType) {
  const mime = String(mimeType || '').toLowerCase()
  if (mime.includes('mp4') || mime.includes('m4a') || mime.includes('aac')) return 'm4a'
  if (mime.includes('mpeg') || mime.includes('mp3')) return 'mp3'
  if (mime.includes('ogg')) return 'ogg'
  if (mime.includes('wav')) return 'wav'
  return 'webm'
}

async function transcribeAudioBuffer(buffer, { mimeType, durationMs, fetchImpl, env } = {}) {
  const cfg = readVoiceTranscribeConfig(env)
  const runtimeEnv = env || process.env
  const paidAllowed =
    Boolean(env)
    || runtimeEnv.NODE_ENV === 'production'
    || runtimeEnv.PARLE_ALLOW_PAID_PROVIDER === '1'
  const apiKey = paidAllowed ? runtimeEnv.OPENAI_API_KEY : ''
  if (!apiKey) {
    const err = new Error('missing_api_key')
    err.code = 'missing_api_key'
    throw err
  }
  if (!buffer || !buffer.length) {
    const err = new Error('empty_audio')
    err.code = 'empty_audio'
    throw err
  }
  if (buffer.length > cfg.maxBytes) {
    const err = new Error('audio_too_large')
    err.code = 'audio_too_large'
    throw err
  }
  const seconds = Math.max(1, Math.ceil(Number(durationMs || 0) / 1000) || 1)
  if (seconds > cfg.maxSeconds) {
    const err = new Error('audio_too_long')
    err.code = 'audio_too_long'
    throw err
  }

  const form = new FormData()
  const file = new Blob([buffer], { type: mimeType || 'audio/webm' })
  form.append('file', file, `speech.${extensionForMime(mimeType)}`)
  form.append('model', cfg.model)
  form.append('prompt', CONTEXT_PROMPT)
  form.append('response_format', 'json')
  form.append('languages', JSON.stringify(LANGUAGES))
  form.append('keywords', JSON.stringify(KEYWORDS))

  const fetchFn = fetchImpl || fetch
  const res = await fetchFn('https://api.openai.com/v1/audio/transcriptions', {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey}` },
    body: form,
  })
  if (!res.ok) {
    const err = new Error('transcribe_failed')
    err.code = 'transcribe_failed'
    err.status = res.status
    throw err
  }
  const payload = await res.json()
  const text = String(payload?.text || '')
    .replace(/\s+/g, ' ')
    .trim()
  return { text, seconds, model: cfg.model }
}

module.exports = {
  CONTEXT_PROMPT,
  KEYWORDS,
  LANGUAGES,
  decodeAudioPayload,
  transcribeAudioBuffer,
}

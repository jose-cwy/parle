const test = require('node:test')
const assert = require('node:assert/strict')
const {
  isVoiceTranscribeAllowed,
  publicVoiceStatus,
  readVoiceTranscribeConfig,
} = require('../../lib/parle/voiceTranscribeConfig')
const { decodeAudioPayload, transcribeAudioBuffer } = require('../../lib/parle/voiceTranscribe')
const { takeVoiceUsage, resetVoiceUsage } = require('../../lib/parle/voiceUsage')
const { resolveTier, TIERS } = require('../../lib/rateLimiter')

test('paid transcription stays off by default', () => {
  const cfg = readVoiceTranscribeConfig({})
  assert.equal(cfg.enabled, false)
  assert.equal(cfg.model, 'gpt-transcribe')
  assert.equal(publicVoiceStatus({ authed: true }, {}).enabled, false)
  assert.equal(isVoiceTranscribeAllowed({ authed: true }, {}).ok, false)
})

test('allowlist and guest flags gate access', () => {
  const env = {
    PARLE_VOICE_TRANSCRIBE: '1',
    PARLE_VOICE_TRANSCRIBE_ALLOWLIST: 'founder@parle.chat',
  }
  assert.equal(isVoiceTranscribeAllowed({ authed: true, email: 'other@x.com' }, env).ok, false)
  assert.equal(isVoiceTranscribeAllowed({ authed: true, email: 'founder@parle.chat' }, env).ok, true)
  assert.equal(isVoiceTranscribeAllowed({ authed: false }, { PARLE_VOICE_TRANSCRIBE: '1' }).ok, false)
  assert.equal(
    isVoiceTranscribeAllowed({ authed: false }, { PARLE_VOICE_TRANSCRIBE: '1', PARLE_VOICE_TRANSCRIBE_GUESTS: '1' }).ok,
    true,
  )
})

test('mocked gpt-transcribe call does not rewrite and uses the current model', async () => {
  const audio = Buffer.from('fake-audio').toString('base64')
  const buffer = decodeAudioPayload(audio)
  let captured
  const fetchImpl = async (url, options) => {
    captured = { url, options }
    return {
      ok: true,
      json: async () => ({ text: 'lah I miss them sia' }),
    }
  }
  const result = await transcribeAudioBuffer(buffer, {
    mimeType: 'audio/webm',
    durationMs: 2500,
    fetchImpl,
    env: { PARLE_VOICE_TRANSCRIBE: '1', OPENAI_API_KEY: 'test-key' },
  })
  assert.equal(result.model, 'gpt-transcribe')
  assert.equal(result.text, 'lah I miss them sia')
  assert.match(captured.url, /audio\/transcriptions/)
  assert.equal(captured.options.headers.Authorization, 'Bearer test-key')
})

test('voice usage and rate-limit tiers cap cost', () => {
  resetVoiceUsage()
  const cfg = {
    dailySeconds: 5,
    dailyRequests: 2,
    minuteRequests: 6,
  }
  assert.equal(takeVoiceUsage('u1', 3, cfg).ok, true)
  assert.equal(takeVoiceUsage('u1', 3, cfg).ok, false)
  resetVoiceUsage()
  assert.equal(takeVoiceUsage('u1', 1, cfg).ok, true)
  assert.equal(takeVoiceUsage('u1', 1, cfg).ok, true)
  assert.equal(takeVoiceUsage('u1', 1, cfg).ok, false)
  assert.equal(resolveTier('/api/voice/transcribe'), 'voiceTranscribe')
  assert.equal(TIERS.voiceTranscribe.limit, 6)
})

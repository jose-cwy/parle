const DEFAULT_MODEL = 'gpt-transcribe'
const DEFAULT_MAX_BYTES = 6 * 1024 * 1024
const DEFAULT_MAX_SECONDS = 15 * 60
const DEFAULT_DAILY_SECONDS = 10 * 60
const DEFAULT_DAILY_REQUESTS = 20
const DEFAULT_MINUTE_REQUESTS = 6
const PRICE_PER_MINUTE = 0.0045

function flagOn(value) {
  const raw = String(value || '')
    .trim()
    .toLowerCase()
  return raw === '1' || raw === 'on' || raw === 'true'
}

function parseList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim().toLowerCase())
    .filter(Boolean)
}

function parsePositiveInt(value, fallback) {
  const next = Number(value)
  if (!Number.isFinite(next) || next <= 0) return fallback
  return Math.floor(next)
}

function readVoiceTranscribeConfig(env = process.env) {
  const enabled = flagOn(env.PARLE_VOICE_TRANSCRIBE)
  const guests = flagOn(env.PARLE_VOICE_TRANSCRIBE_GUESTS)
  const allowlist = parseList(env.PARLE_VOICE_TRANSCRIBE_ALLOWLIST)
  return {
    enabled,
    guests,
    allowlist,
    model: String(env.PARLE_VOICE_TRANSCRIBE_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL,
    maxBytes: parsePositiveInt(env.PARLE_VOICE_MAX_BYTES, DEFAULT_MAX_BYTES),
    maxSeconds: parsePositiveInt(env.PARLE_VOICE_MAX_SECONDS, DEFAULT_MAX_SECONDS),
    dailySeconds: parsePositiveInt(env.PARLE_VOICE_DAILY_SECONDS, DEFAULT_DAILY_SECONDS),
    dailyRequests: parsePositiveInt(env.PARLE_VOICE_DAILY_REQUESTS, DEFAULT_DAILY_REQUESTS),
    minuteRequests: parsePositiveInt(env.PARLE_VOICE_MINUTE_REQUESTS, DEFAULT_MINUTE_REQUESTS),
    pricePerMinute: PRICE_PER_MINUTE,
  }
}

function isVoiceTranscribeAllowed({ email, authed } = {}, env = process.env) {
  const cfg = readVoiceTranscribeConfig(env)
  if (!cfg.enabled) return { ok: false, reason: 'disabled', cfg }
  if (!authed && !cfg.guests) return { ok: false, reason: 'auth_required', cfg }
  if (cfg.allowlist.length) {
    const needle = String(email || '').trim().toLowerCase()
    if (!cfg.allowlist.includes(needle)) return { ok: false, reason: 'not_allowlisted', cfg }
  }
  return { ok: true, cfg }
}

function publicVoiceStatus({ email, authed } = {}, env = process.env) {
  const access = isVoiceTranscribeAllowed({ email, authed }, env)
  const enabled = access.ok
  return {
    enabled,
    provider: enabled ? access.cfg.model : 'browser',
    maxSeconds: access.cfg.maxSeconds,
    maxBytes: access.cfg.maxBytes,
    disclosure: enabled
      ? 'parlé may send this recording to a transcription service. Recordings are not saved. Crisis help starts after you send.'
      : 'Your browser may send audio to transcribe speech. parlé does not save recordings. Crisis help starts after you send.',
  }
}

module.exports = {
  DEFAULT_MODEL,
  PRICE_PER_MINUTE,
  readVoiceTranscribeConfig,
  isVoiceTranscribeAllowed,
  publicVoiceStatus,
}

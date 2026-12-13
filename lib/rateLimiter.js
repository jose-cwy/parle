/**
 * Rate limit tier definitions for parlé API routes.
 * Uses the in-memory limiter in lib/security/rateLimit.js (Next.js API routes).
 */

const { rateLimit, getClientIp, resetRateLimitBuckets } = require('./security/rateLimit')

const TIERS = {
  authStrict: {
    limit: 10,
    windowMs: 15 * 60 * 1000,
    error: 'too_many_attempts',
    message: 'too many attempts. please wait.',
  },
  authRead: {
    limit: 120,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
  guestChat: {
    limit: 10,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many messages. take a breath.',
    retryAfter: 60,
  },
  userChat: {
    // Logged-in support chats can be bursty (venting, retries after a lock).
    // 20/min interrupted a 12-turn acceptance session after a prior failed run.
    // 40/min still stops scripts; guest stays 10/min plus the daily guest cap.
    limit: 40,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many messages. take a breath.',
    retryAfter: 60,
  },
  chatRead: {
    limit: 120,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
  chat: {
    limit: 120,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
  settings: {
    limit: 120,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
  guestEmail: {
    limit: 5,
    windowMs: 60 * 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
  voiceTranscribe: {
    limit: 6,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many transcription requests. please wait.',
    retryAfter: 60,
  },
  chaptersSave: {
    limit: 20,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many saves. please wait a moment.',
  },
  default: {
    limit: 60,
    windowMs: 60 * 1000,
    error: 'rate_limited',
    message: 'too many requests. please wait.',
  },
}

function resolveTier(pathname) {
  const path = String(pathname || '').split('?')[0]
  if (
    path === '/api/auth/login'
    || path === '/api/auth/register'
    || path === '/api/auth/verify-email'
    || path === '/api/auth/verify-email/resend'
    || path === '/api/auth/verify-email/change'
    || path === '/api/auth/google/start'
    || path === '/api/auth/google/complete'
  ) return 'authStrict'
  if (path.startsWith('/api/auth')) return 'authRead'
  if (path === '/api/chat/guest-send') return 'guestChat'
  if (path === '/api/guest/email') return 'guestEmail'
  if (path === '/api/chat/send') return 'userChat'
  if (/^\/api\/conversations\/[^/]+\/messages\/?$/.test(path)) return 'userChat'
  if (path.startsWith('/api/conversations')) return 'chat'
  if (path === '/api/voice/transcribe') return 'voiceTranscribe'
  if (path === '/api/chapters') return 'chaptersSave'
  if (path.startsWith('/api/chat/')) return 'chatRead'
  if (
    path === '/api/user/settings'
    || path === '/api/user/parle-settings'
    || path === '/api/user/last-session-summary'
    || path === '/api/user/living-profile'
  ) return 'settings'
  return 'default'
}

function buildRateKey(tier, req, userId) {
  const ip = getClientIp(req)
  if (userId) return `${tier}:user:${userId}`
  return `${tier}:ip:${ip}`
}

function resolveUserChatLimit(cfg, env = process.env) {
  if (cfg !== TIERS.userChat) return cfg
  if (String(env.NODE_ENV || '') === 'production') return cfg
  const testLimit = Number(env.PARLE_USERCHAT_BURST || 0)
  if (env.PARLE_V2_TEST_STUB === '1' && testLimit > 0 && testLimit < cfg.limit) {
    return { ...cfg, limit: Math.floor(testLimit) }
  }
  return cfg
}

function checkRateLimit(req, { tier: tierOverride, userId } = {}) {
  const path = (req.url || '').split('?')[0]
  const tierName = tierOverride || resolveTier(path)
  const cfg = resolveUserChatLimit(TIERS[tierName] || TIERS.default)
  const key = buildRateKey(tierName, req, userId)
  const allowed = rateLimit(key, { limit: cfg.limit, windowMs: cfg.windowMs })
  return { allowed, tierName, cfg }
}

function sendRateLimitResponse(res, cfg) {
  return res.status(429).json({
    error: cfg.error || 'rate_limited',
    message: cfg.message || 'too many requests. please wait.',
    ...(cfg.retryAfter ? { retryAfter: cfg.retryAfter } : {}),
  })
}

module.exports = {
  TIERS,
  resolveTier,
  buildRateKey,
  resolveUserChatLimit,
  checkRateLimit,
  sendRateLimitResponse,
  getClientIp,
  resetRateLimitBuckets,
}

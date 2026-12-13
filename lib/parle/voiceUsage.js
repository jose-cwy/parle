const { rateLimit, resetRateLimitBuckets } = require('../security/rateLimit')

const daily = new Map()

function dayKey(now = Date.now()) {
  return new Date(now).toISOString().slice(0, 10)
}

function takeVoiceUsage(id, seconds, cfg, now = Date.now()) {
  const key = String(id || 'unknown')
  const stamp = dayKey(now)
  let bucket = daily.get(key)
  if (!bucket || bucket.day !== stamp) {
    bucket = { day: stamp, seconds: 0, requests: 0 }
    daily.set(key, bucket)
  }
  if (bucket.requests + 1 > cfg.dailyRequests) {
    return { ok: false, reason: 'daily_requests' }
  }
  if (bucket.seconds + seconds > cfg.dailySeconds) {
    return { ok: false, reason: 'daily_seconds' }
  }
  const burst = rateLimit(`voice:${key}`, {
    limit: cfg.minuteRequests,
    windowMs: 60 * 1000,
  })
  if (!burst) return { ok: false, reason: 'rate_limited' }
  bucket.requests += 1
  bucket.seconds += seconds
  return { ok: true, usedSeconds: bucket.seconds, usedRequests: bucket.requests }
}

function resetVoiceUsage() {
  daily.clear()
  resetRateLimitBuckets()
}

module.exports = {
  takeVoiceUsage,
  resetVoiceUsage,
}

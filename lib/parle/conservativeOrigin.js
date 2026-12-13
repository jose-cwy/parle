const CONSERVATIVE_ORIGIN = 'p33h-conservative'
const ALLOWED_SITUATION_KEYS = new Set(['situation:stage', 'situation:timeline', 'direction:arc'])

function isConservativeEligibleKey(key) {
  const value = String(key || '')
  if (ALLOWED_SITUATION_KEYS.has(value)) return true
  return value.startsWith('person:n:') || value.startsWith('person:r:')
}

function isVerifiedConservativeFact(fact) {
  if (!fact || fact.origin !== CONSERVATIVE_ORIGIN) return false
  return isConservativeEligibleKey(fact.key)
}

module.exports = {
  CONSERVATIVE_ORIGIN,
  isConservativeEligibleKey,
  isVerifiedConservativeFact,
}

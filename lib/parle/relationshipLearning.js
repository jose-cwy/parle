const { isProductionEnv } = require('./devRuntime')

function relationshipLearningEnabled(env = process.env) {
  if (isProductionEnv(env)) return true
  const raw = String(env.PARLE_RELATIONSHIP_LEARNING || '').trim().toLowerCase()
  return raw === '1' || raw === 'on' || raw === 'true'
}

function relationshipLearningPaused(env = process.env) {
  return !relationshipLearningEnabled(env)
}

function conservativeMemoryEnabled(env = process.env) {
  if (isProductionEnv(env)) return false
  return relationshipLearningEnabled(env)
}

function lastSessionSummaryInjectEnabled(env = process.env) {
  if (isProductionEnv(env)) return true
  const raw = String(env.PARLE_SESSION_SUMMARY_INJECT || '').trim().toLowerCase()
  if (raw === '0' || raw === 'off' || raw === 'false') return false
  if (raw === '1' || raw === 'on' || raw === 'true') return true
  return String(env.NODE_ENV || '').trim() !== 'development'
}

function lastSessionSummaryGenerateEnabled(env = process.env) {
  if (isProductionEnv(env)) return true
  const raw = String(env.PARLE_SESSION_SUMMARY_GENERATE || '').trim().toLowerCase()
  if (raw === '0' || raw === 'off' || raw === 'false') return false
  if (raw === '1' || raw === 'on' || raw === 'true') return true
  return String(env.NODE_ENV || '').trim() !== 'development'
}

module.exports = {
  relationshipLearningEnabled,
  relationshipLearningPaused,
  conservativeMemoryEnabled,
  lastSessionSummaryInjectEnabled,
  lastSessionSummaryGenerateEnabled,
}

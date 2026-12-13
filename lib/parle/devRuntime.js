function isProductionEnv(env = process.env) {
  return String(env.NODE_ENV || '') === 'production'
}

function allowSyntheticFaults(env = process.env) {
  return !isProductionEnv(env) && String(env.PARLE_SYNTHETIC_LOCAL || '') === '1'
}

function allowBrowserTestHooks() {
  return process.env.NODE_ENV !== 'production'
}

module.exports = {
  isProductionEnv,
  allowSyntheticFaults,
  allowBrowserTestHooks,
}

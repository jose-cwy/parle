/**
 * Fail-safe database identity checks for synthetic tests and local Chapters.
 * Never logs the connection string or credentials.
 */

const BLOCKED_HOST_RE = /(^|\.)neon\.tech$/i

function databaseHost(connectionString) {
  const raw = String(connectionString || '').trim()
  if (!raw) return ''
  try {
    const normalized = raw.replace(/^postgres(ql)?:/i, 'http:')
    return new URL(normalized).hostname || ''
  } catch {
    return ''
  }
}

function isLocalDatabaseHost(host) {
  const name = String(host || '').toLowerCase()
  return name === '127.0.0.1' || name === 'localhost' || name === '::1'
}

function assertIsolatedDatabaseUrl(connectionString, { purpose = 'test' } = {}) {
  const raw = String(connectionString || '').trim()
  if (!raw) {
    const error = new Error(`${purpose}_database_url_missing`)
    error.code = 'ISOLATED_DB_MISSING'
    throw error
  }
  const host = databaseHost(raw)
  if (!host) {
    const error = new Error(`${purpose}_database_url_unparseable`)
    error.code = 'ISOLATED_DB_INVALID'
    throw error
  }
  if (BLOCKED_HOST_RE.test(host) || /neon/i.test(host)) {
    const error = new Error(`${purpose}_refused_remote_database`)
    error.code = 'ISOLATED_DB_REMOTE'
    error.hostKind = 'remote'
    throw error
  }
  if (!isLocalDatabaseHost(host)) {
    const error = new Error(`${purpose}_refused_non_local_database`)
    error.code = 'ISOLATED_DB_NON_LOCAL'
    error.hostKind = 'non_local'
    throw error
  }
  return { host, local: true }
}

function allowRemoteDatabase(env = process.env) {
  return env.PARLE_ALLOW_REMOTE_DATABASE === '1'
}

function shouldEnforceIsolatedDatabase(env = process.env) {
  if (allowRemoteDatabase(env)) return false
  if (
    env.PARLE_SYNTHETIC_LOCAL === '1'
    || env.PARLE_REQUIRE_SYNTHETIC_DB === '1'
    || env.NODE_ENV === 'test'
  ) {
    return true
  }
  // Production keeps its configured database. Local and unspecified runtimes fail closed.
  if (env.NODE_ENV === 'production') return false
  return true
}

module.exports = {
  databaseHost,
  isLocalDatabaseHost,
  assertIsolatedDatabaseUrl,
  shouldEnforceIsolatedDatabase,
  allowRemoteDatabase,
}

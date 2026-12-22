/**
 * Simple NeonDB (Postgres) helper using `pg` Pool.
 * Exports a query function used across API routes.
 */
const { Pool } = require('pg')
const {
  assertIsolatedDatabaseUrl,
  shouldEnforceIsolatedDatabase,
  databaseHost,
  isLocalDatabaseHost,
} = require('./parle/assertIsolatedDatabase')

function connectionStringWithVerifyFull(connectionString) {
  if (!connectionString) return connectionString
  return String(connectionString).replace(
    /([?&]sslmode=)(require|prefer|verify-ca)\b/i,
    '$1verify-full',
  )
}

let pool = null

function getPool() {
  if (pool) return pool

  const connectionString = connectionStringWithVerifyFull(process.env.DATABASE_URL)
  if (!connectionString) {
    console.warn('DATABASE_URL not set — DB calls will fail in runtime')
  } else if (shouldEnforceIsolatedDatabase()) {
    assertIsolatedDatabaseUrl(connectionString, { purpose: 'runtime' })
  } else if (process.env.NODE_ENV !== 'production' && process.env.PARLE_ALLOW_REMOTE_DATABASE !== '1') {
    assertIsolatedDatabaseUrl(connectionString, { purpose: 'runtime' })
  }

  const wantsSsl = /sslmode=(require|verify-full|verify-ca)/i.test(String(connectionString || ''))
    || /neon\.tech/i.test(String(connectionString || ''))
  const localHost = isLocalDatabaseHost(databaseHost(connectionString))
  const localSslOff = localHost && process.env.DATABASE_SSL === 'false'

  pool = new Pool({
    connectionString,
    max: 5,
    connectionTimeoutMillis: 8000,
    idleTimeoutMillis: 10000,
    ssl:
      localSslOff
        ? false
        : process.env.NODE_ENV === 'production'
          || process.env.DATABASE_SSL === 'true'
          || wantsSsl
          ? { rejectUnauthorized: true }
          : false,
  })
  return pool
}

module.exports = {
  query: (text, params) => getPool().query(text, params),
  get pool() {
    return getPool()
  },
}
module.exports.default = module.exports

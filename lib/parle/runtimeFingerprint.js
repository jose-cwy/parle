const crypto = require('crypto')

function classifyDatabaseUrl(raw) {
  const value = String(raw || '')
  if (!value) return { kind: 'unset', hostHash: null, urlHash: null, userHash: null }
  let kind = 'other'
  if (/neon\.tech/i.test(value)) kind = 'neon'
  else if (/127\.0\.0\.1|localhost/i.test(value)) kind = 'loopback'
  const urlHash = crypto.createHash('sha256').update(value).digest('hex').slice(0, 12)
  let hostHash = null
  let userHash = null
  try {
    const parsed = new URL(value.replace(/^postgres(ql)?:/i, 'http:'))
    hostHash = crypto.createHash('sha256').update(parsed.hostname).digest('hex').slice(0, 12)
    userHash = crypto.createHash('sha256').update(parsed.username || '').digest('hex').slice(0, 8)
  } catch {
    hostHash = 'unparsed'
  }
  return { kind, hostHash, urlHash, userHash }
}

function developmentRuntimeFingerprint(env = process.env) {
  if (String(env.NODE_ENV || '') === 'production') return null
  const db = classifyDatabaseUrl(env.DATABASE_URL)
  return {
    pid: process.pid,
    nodeEnv: env.NODE_ENV || null,
    databaseKind: db.kind,
    databaseHostHash: db.hostHash,
    databaseUrlHash: db.urlHash,
    databaseUserHash: db.userHash,
    rehearsalUrlSet: Boolean(env.REHEARSAL_DATABASE_URL),
    syntheticLocal: env.PARLE_SYNTHETIC_LOCAL === '1',
    v2TestStub: env.PARLE_V2_TEST_STUB === '1',
    v2Writes: env.PARLE_V2_WRITES === '1',
    v2Surface: env.NEXT_PUBLIC_PARLE_V2_SURFACE === '1',
  }
}

module.exports = {
  classifyDatabaseUrl,
  developmentRuntimeFingerprint,
}

const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')

const PRIMARY_BRANCH_ID = 'br-morning-sun-apghun9g'
const EXPECTED_PROJECT_ID = 'little-truth-88273418'
const CURRENT_REHEARSAL_BRANCH = 'br-shiny-frost-apd5h6ij'
const SYNTHETIC_LOCAL_BRANCH_ID = 'br-synthetic-local-only'
// Fail-closed for application runtime and npm scripts. Never set this true.
// One-shot primary CLI enablement is argv-only: --enable-primary-execute=<op>
// on scripts/primary-cutover-operator.js. Environment variables are ignored.
const PRIMARY_CUTOVER_EXECUTE_ENABLED = false
const EXPIRED_REHEARSAL_BRANCHES = Object.freeze([
  'br-misty-recipe-apcj8oyo',
  'br-square-unit-apbswjj3',
  'br-rough-lab-apixtzmm',
  'br-shy-waterfall-ap2w3uy6',
])

function isLoopbackDatabaseUrl(connectionString) {
  const raw = String(connectionString || '')
  if (!raw) return false
  try {
    const host = new URL(raw.replace(/^postgres(ql)?:/i, 'https:')).hostname
    return host === '127.0.0.1' || host === 'localhost' || host === '::1'
  } catch {
    return /@127\.0\.0\.1\b|@localhost\b/i.test(raw)
  }
}

function syntheticLocalEnabled(env = process.env) {
  return String(env.PARLE_SYNTHETIC_LOCAL || '') === '1'
    && isLoopbackDatabaseUrl(env.DATABASE_URL)
}

function publicHost(connectionString) {
  try {
    return new URL(String(connectionString).replace(/^postgres(ql)?:/i, 'https:')).hostname
  } catch {
    return 'unparsed'
  }
}

function resolveRehearsalUrl(env = process.env) {
  const url = String(env.REHEARSAL_DATABASE_URL || '').trim()
  if (!url) {
    throw new Error('REHEARSAL_DATABASE_URL is not set')
  }
  return url
}

function applyRehearsalEncryptionKey(env = process.env) {
  const dedicated = String(env.REHEARSAL_DATA_ENCRYPTION_KEY || '').trim()
  if (!dedicated) {
    throw new Error('REHEARSAL_DATA_ENCRYPTION_KEY is not set')
  }
  env.DATA_ENCRYPTION_KEY = dedicated
  return dedicated
}

function parseRehearsalFlags(argv, env = process.env) {
  const args = {
    rehearsal: false,
    identityOnly: false,
    requireBranch: null,
    dryRun: false,
    allowDestructive: false,
    retryFailed: false,
    databaseUrl: '',
    migration: null,
    expectedChecksum: null,
    authorizePrimaryAdditive: false,
    executePrimary0003: false,
    executePrimary0004: false,
    executePrimary0005: false,
    executePrimary0006: false,
    executePrimary0007: false,
    executePrimary0008: false,
    executePrimary0009: false,
    executePrimary0010: false,
    executePrimary0011: false,
    executePrimary0012: false,
    executePrimary0013: false,
    rehearsePrimaryAuthorization: false,
    intendedPrimaryBranch: null,
    databaseUrlFlag: false,
  }
  for (const raw of argv.slice(2)) {
    if (raw === '--rehearsal') args.rehearsal = true
    else if (raw === '--identity-only') args.identityOnly = true
    else if (raw === '--dry-run') args.dryRun = true
    else if (raw === '--allow-destructive') args.allowDestructive = true
    else if (raw === '--retry-failed') args.retryFailed = true
    else if (raw === '--authorize-primary-additive') args.authorizePrimaryAdditive = true
    else if (raw === '--execute-primary-0003') args.executePrimary0003 = true
    else if (raw === '--execute-primary-0004') args.executePrimary0004 = true
    else if (raw === '--execute-primary-0005') args.executePrimary0005 = true
    else if (raw === '--execute-primary-0006') args.executePrimary0006 = true
    else if (raw === '--execute-primary-0007') args.executePrimary0007 = true
    else if (raw === '--execute-primary-0008') args.executePrimary0008 = true
    else if (raw === '--execute-primary-0009') args.executePrimary0009 = true
    else if (raw === '--execute-primary-0010') args.executePrimary0010 = true
    else if (raw === '--execute-primary-0011') args.executePrimary0011 = true
    else if (raw === '--execute-primary-0012') args.executePrimary0012 = true
    else if (raw === '--execute-primary-0013') args.executePrimary0013 = true
    else if (raw === '--rehearse-primary-authorization') args.rehearsePrimaryAuthorization = true
    else if (raw.startsWith('--require-branch=')) args.requireBranch = raw.slice('--require-branch='.length)
    else if (raw.startsWith('--intended-primary-branch=')) {
      args.intendedPrimaryBranch = raw.slice('--intended-primary-branch='.length)
    }
    else if (raw.startsWith('--database-url=')) {
      args.databaseUrlFlag = true
      args.databaseUrl = raw.slice('--database-url='.length)
    }
    else if (raw.startsWith('--migration=')) args.migration = raw.slice('--migration='.length)
    else if (raw.startsWith('--expected-checksum=')) args.expectedChecksum = raw.slice('--expected-checksum='.length)
  }
  if (args.rehearsal) {
    // Never fall back to DATABASE_URL or --database-url=.
    args.databaseUrl = resolveRehearsalUrl(env)
  } else if (!args.databaseUrl) {
    args.databaseUrl = String(env.DATABASE_URL || '').trim()
  }
  return args
}

module.exports = {
  loadEnvLocal,
  publicHost,
  resolveRehearsalUrl,
  applyRehearsalEncryptionKey,
  parseRehearsalFlags,
  isLoopbackDatabaseUrl,
  syntheticLocalEnabled,
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  CURRENT_REHEARSAL_BRANCH,
  SYNTHETIC_LOCAL_BRANCH_ID,
  PRIMARY_CUTOVER_EXECUTE_ENABLED,
  EXPIRED_REHEARSAL_BRANCHES,
}

const test = require('node:test')
const assert = require('node:assert/strict')
const {
  assertIsolatedDatabaseUrl,
  databaseHost,
} = require('../../lib/parle/assertIsolatedDatabase')

test('loadEnvLocal does not copy DATABASE_URL from a local env file', () => {
  const { loadEnvLocal } = require('../helpers/loadEnvLocal')
  const previous = process.env.DATABASE_URL
  delete process.env.DATABASE_URL
  loadEnvLocal()
  assert.equal(process.env.DATABASE_URL, undefined)
  if (previous != null) process.env.DATABASE_URL = previous
})

test('db.js refuses a Neon URL before opening a pool', () => {
  const { spawnSync } = require('child_process')
  const result = spawnSync(process.execPath, ['-e', `
    process.env.PARLE_REQUIRE_SYNTHETIC_DB = '1'
    process.env.DATABASE_URL = 'postgresql://user:secret@ep-example.us-east-1.aws.neon.tech/neondb?sslmode=require'
    try {
      require('./lib/db').query('SELECT 1')
      console.log('connected')
      process.exit(2)
    } catch (error) {
      console.log(error.code || error.message)
      process.exit(error.code === 'ISOLATED_DB_REMOTE' ? 0 : 1)
    }
  `], { cwd: require('path').join(__dirname, '..', '..'), encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /ISOLATED_DB_REMOTE/)
  assert.doesNotMatch(result.stdout, /connected/)
})

test('default local runtime refuses a Neon URL before opening a pool', () => {
  const { spawnSync } = require('child_process')
  const result = spawnSync(process.execPath, ['-e', `
    delete process.env.PARLE_REQUIRE_SYNTHETIC_DB
    delete process.env.PARLE_SYNTHETIC_LOCAL
    delete process.env.PARLE_ALLOW_REMOTE_DATABASE
    process.env.NODE_ENV = 'development'
    process.env.DATABASE_URL = 'postgresql://user:secret@ep-example.us-east-1.aws.neon.tech/neondb?sslmode=require'
    try {
      require('./lib/db').query('SELECT 1')
      console.log('connected')
      process.exit(2)
    } catch (error) {
      console.log(error.code || error.message)
      process.exit(error.code === 'ISOLATED_DB_REMOTE' ? 0 : 1)
    }
  `], { cwd: require('path').join(__dirname, '..', '..'), encoding: 'utf8' })
  assert.equal(result.status, 0, result.stdout + result.stderr)
  assert.match(result.stdout, /ISOLATED_DB_REMOTE/)
  assert.doesNotMatch(result.stdout, /connected/)
})

test('isolated database helper refuses remote URLs without connecting', () => {
  assert.equal(databaseHost('postgresql://parle@127.0.0.1:5432/parle_synth'), '127.0.0.1')
  assert.doesNotThrow(() => assertIsolatedDatabaseUrl('postgresql://parle@127.0.0.1:33868/parle_synth'))
  assert.throws(
    () => assertIsolatedDatabaseUrl('postgresql://user:secret@ep-example.neon.tech/neondb?sslmode=require'),
    (error) => error.code === 'ISOLATED_DB_REMOTE',
  )
  assert.throws(
    () => assertIsolatedDatabaseUrl('postgresql://parle@db.example.com:5432/parle'),
    (error) => error.code === 'ISOLATED_DB_NON_LOCAL',
  )
  assert.throws(
    () => assertIsolatedDatabaseUrl(''),
    (error) => error.code === 'ISOLATED_DB_MISSING',
  )
})

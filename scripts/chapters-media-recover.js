#!/usr/bin/env node
/**
 * Local Chapters media recovery. Requires an isolated synthetic DATABASE_URL.
 * This is an operator CLI, not a production scheduler.
 */
const { assertIsolatedDatabaseUrl } = require('../lib/parle/assertIsolatedDatabase')

assertIsolatedDatabaseUrl(process.env.DATABASE_URL, { purpose: 'chapters-recover' })
process.env.PARLE_REQUIRE_SYNTHETIC_DB = '1'

;(async () => {
  const { recoverOrphanedChapterMedia } = require('../lib/parle/chaptersDb')
  const result = await recoverOrphanedChapterMedia()
  process.stdout.write(`${JSON.stringify(result)}\n`)
  await require('../lib/db').pool.end().catch(() => {})
})().catch((error) => {
  process.stderr.write(`${error.code || error.message}\n`)
  process.exit(1)
})

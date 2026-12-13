#!/usr/bin/env node
/**
 * Development-only generation_usage summary.
 * Does not treat eval harness prices as billed rates.
 * Set PARLE_USAGE_INPUT_USD_PER_M and PARLE_USAGE_OUTPUT_USD_PER_M for estimates.
 */
const path = require('path')
const { Client } = require('pg')
const { loadEnvLocal, publicHost } = require('./rehearsalEnv')
const { looksLikePrimaryDatabaseUrl } = require('../lib/parle/generationUsage')
const { parsePrices, summarizeGenerationUsage } = require('../lib/parle/generationUsageReport')

async function main() {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('refusing to run usage report in production')
  }
  loadEnvLocal()
  const rehearsal = process.argv.includes('--rehearsal')
  const url = rehearsal
    ? process.env.REHEARSAL_DATABASE_URL
    : process.env.DATABASE_URL
  if (!url) {
    throw new Error(rehearsal ? 'REHEARSAL_DATABASE_URL missing' : 'DATABASE_URL missing')
  }
  if (looksLikePrimaryDatabaseUrl(url) && process.env.PARLE_GENERATION_USAGE_PRIMARY !== '1') {
    throw new Error('refusing primary database; pass a rehearsal URL or --rehearsal')
  }

  const prices = parsePrices(process.env)
  const client = new Client({
    connectionString: url,
    ssl: /neon\.tech/i.test(url) ? { rejectUnauthorized: true } : false,
  })
  await client.connect()
  try {
    const identity = await client.query(
      `SELECT current_setting('neon.branch_id', true) AS branch_id,
              current_setting('neon.project_id', true) AS project_id`,
    )
    const exists = await client.query(`SELECT to_regclass('public.generation_usage') AS rel`)
    if (!exists.rows[0]?.rel) {
      console.log(JSON.stringify({
        ok: false,
        reason: 'table_missing',
        host: publicHost(url),
        branchId: identity.rows[0]?.branch_id || null,
      }, null, 2))
      return
    }
    const rows = await client.query(
      `SELECT generation_status, provider_success, usage_reported,
              prompt_tokens, completion_tokens, total_tokens, actor_kind
       FROM generation_usage`,
    )
    const summary = summarizeGenerationUsage(rows.rows, { prices })
    console.log(JSON.stringify({
      ok: true,
      host: publicHost(url),
      branchId: identity.rows[0]?.branch_id || null,
      projectId: identity.rows[0]?.project_id || null,
      costNote: summary.estimatedCostUsd == null
        ? 'Monetary figures omitted; set PARLE_USAGE_INPUT_USD_PER_M and PARLE_USAGE_OUTPUT_USD_PER_M for estimates only.'
        : 'Monetary figures are estimates and are not reconciled against provider invoices.',
      summary,
    }, null, 2))
  } finally {
    await client.end()
  }
}

main().catch((error) => {
  console.error(JSON.stringify({
    ok: false,
    code: error.code || null,
    message: String(error.message || error).slice(0, 240),
    script: path.basename(__filename),
  }))
  process.exit(1)
})

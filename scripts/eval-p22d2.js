#!/usr/bin/env node
/**
 * P2.2-D2 Emotional refinement. Dedicated eval.local.json only.
 *   node scripts/eval-p22d2.js
 *   node scripts/eval-p22d2.js --execute --eval-config=eval.local.json
 *   node scripts/eval-p22d2.js --browser
 */
const { runP22d2 } = require('../lib/parle/eval/p22d2/live')
const { runBrowserRegression } = require('../lib/parle/eval/p22d2/browser')

function parseFlags(argv) {
  return {
    execute: argv.includes('--execute'),
    browser: argv.includes('--browser'),
  }
}

async function main() {
  const flags = parseFlags(process.argv)
  if (flags.browser && !flags.execute) {
    const browser = await runBrowserRegression()
    console.log(JSON.stringify({ browser }, null, 2))
    return
  }
  const result = await runP22d2(process.argv)
  if (flags.browser) {
    result.browser = await runBrowserRegression()
  }
  console.log(JSON.stringify(result.dryRun ? { dryRun: true, inventory: result.inventory } : { verdict: result.summary.verdict, spend: result.summary.spend, targetedGates: result.summary.targetedGates, browser: result.browser || null }, null, 2))
}

main().catch((err) => {
  console.error(err.message || err)
  process.exit(1)
})

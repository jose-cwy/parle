#!/usr/bin/env node
/**
 * P2.2-C13 runtime smoke. Dedicated eval.local.json only.
 *   node scripts/eval-p22c13-smoke.js
 *   node scripts/eval-p22c13-smoke.js --execute --eval-config=eval.local.json
 */
const { runP22c13Smoke } = require('../lib/parle/eval/p22c13/smoke')

runP22c13Smoke(process.argv)
  .then((summary) => {
    const payload = {
      freezeOk: summary.freezeOk,
      fpMatch: summary.fpMatch,
      guestFpMatch: summary.guestFpMatch,
      approvedId: summary.approvedId,
      approvedSha: summary.approvedSha,
      previousSha: summary.previousSha,
      productionSha: summary.productionSha,
      crisisBypass: summary.crisisBypass,
      execute: summary.execute,
      providerCalls: summary.providerCalls,
      spendUsd: summary.spendUsd,
      estimatedUsd: summary.estimatedUsd,
    }
    process.stdout.write(`${JSON.stringify(payload, null, 2)}\n`)
    if (!summary.freezeOk || !summary.fpMatch || !summary.guestFpMatch) {
      process.exitCode = 1
    }
  })
  .catch((error) => {
    process.stderr.write(`${error && error.message ? error.message : error}\n`)
    process.exitCode = 1
  })

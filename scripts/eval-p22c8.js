#!/usr/bin/env node
const { runP22c8 } = require('../lib/parle/eval/p22c8/liveSelector')

runP22c8(process.argv)
  .then((result) => {
    if (result.dryRun) {
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            freezeSha256: result.inventory.freezeSha256,
            plannedProviderCalls: result.inventory.estimate.plannedProviderCalls,
            estimatedUsd: result.inventory.estimate.estimatedUsd,
            plannedJobs: result.jobs.length,
          },
          null,
          2,
        ),
      )
      return
    }
    console.log(
      JSON.stringify(
        {
          dryRun: false,
          verdict: result.summary.verdict,
          passes: result.summary.passes,
          spendUsd: result.summary.spend.estimatedUsdAccounted,
          calls: result.summary.spend.calls,
        },
        null,
        2,
      ),
    )
  })
  .catch((error) => {
    console.error(error.message || error)
    process.exit(1)
  })

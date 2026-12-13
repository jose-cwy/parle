#!/usr/bin/env node
const { runP22c9 } = require('../lib/parle/eval/p22c9/liveHybrid')

runP22c9(process.argv)
  .then((result) => {
    if (result.dryRun) {
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            datasetSha256: result.inventory.datasetSha256,
            plannedProviderCalls: result.inventory.plannedProviderCalls,
            estimatedUsd: result.inventory.estimatedUsd,
            c8ProviderAccounted: result.inventory.c8Reconcile.accountedProviderCallsWithUsage,
            c8UnaccountedAttempts: result.inventory.c8Reconcile.persistFailuresLikelyAfterProvider,
          },
          null,
          2,
        ),
      )
      return
    }
    console.log(JSON.stringify({ dryRun: false, verdict: result.summary.verdict, arms: result.summary.arms }, null, 2))
  })
  .catch((error) => {
    console.error(error.message || error)
    process.exit(1)
  })

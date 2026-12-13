#!/usr/bin/env node
const { runP22c10 } = require('../lib/parle/eval/p22c10/liveCompare')

runP22c10(process.argv)
  .then((result) => {
    if (result.dryRun) {
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            candidateSha256: result.inventory.candidateSha256,
            holdoutSha256: result.inventory.holdoutSha256,
            emotionShiftFingerprint: result.inventory.emotionShiftFingerprint,
            plannedProviderCalls: result.inventory.plannedProviderCalls,
            estimatedUsd: result.inventory.estimatedUsd,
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
          arms: result.summary.arms,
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

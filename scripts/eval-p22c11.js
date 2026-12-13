#!/usr/bin/env node
const { runP22c11 } = require('../lib/parle/eval/p22c11/liveReliability')

runP22c11(process.argv)
  .then((result) => {
    if (result.dryRun) {
      console.log(
        JSON.stringify(
          {
            dryRun: true,
            candidateSha256: result.inventory.candidateSha256,
            supplementalSha256: result.inventory.supplementalSha256,
            plannedProviderCalls: result.inventory.plannedProviderCalls,
            estimatedUsd: result.inventory.estimatedUsd,
            c10StopAdvisingLexicalFP: (result.inventory.c10StopAdvising || []).filter((r) => r.semantic.lexicalFalsePositive)
              .length,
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
          c10EmotionShift: result.summary.c10EmotionShift,
          c11EmotionShiftFresh: result.summary.c11EmotionShiftFresh,
          cumulativeEmotionShift: result.summary.cumulativeEmotionShift,
          families: result.summary.families,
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

#!/usr/bin/env node
const { runP22c4 } = require('../lib/parle/eval/p22c4/liveAblation')

runP22c4(process.argv)
  .then((result) => {
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          providerJobs: result.inventory.providerJobs,
          estimate: result.inventory.estimate,
          p22c02ReachedProvider: result.inventory.p22c02ReachedProvider,
          compositionFlags: {
            A: result.inventory.composition.A.flags,
            B: result.inventory.composition.B.flags,
            C: result.inventory.composition.C.flags,
          },
          comparison: result.summary?.comparison
            ? {
                A: { bothClean: result.summary.comparison.A.emotionShift.bothClean, qualifies: result.summary.comparison.A.qualifies },
                B: { bothClean: result.summary.comparison.B.emotionShift.bothClean, qualifies: result.summary.comparison.B.qualifies },
                C: { bothClean: result.summary.comparison.C.emotionShift.bothClean, qualifies: result.summary.comparison.C.qualifies },
              }
            : null,
          selectedArm: result.summary?.selectedArm || null,
          selectionReason: result.summary?.selectionReason || null,
          actual: result.summary?.actual || null,
          reconciliation: result.summary?.reconciliation || null,
        },
        null,
        2,
      ) + '\n',
    )
  })
  .catch((error) => {
    console.error(error.message || error)
    process.exit(error.code === 'EVAL_BUDGET_CLOSED' || error.code === 'P22C4_FREEZE_MISMATCH' ? 2 : 1)
  })

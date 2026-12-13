#!/usr/bin/env node
const { runP22c5 } = require('../lib/parle/eval/p22c5/liveOracle')

runP22c5(process.argv)
  .then((result) => {
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          plannedJobs: result.inventory.plannedJobs,
          providerJobs: result.inventory.providerJobs,
          estimate: result.inventory.estimate,
          armRMatchesC4ArmC: result.inventory.armRMatchesC4ArmC,
          armSHasStrategyBlock: result.inventory.armSHasStrategyBlock,
          feasibilityLabel: result.summary?.feasibilityLabel || null,
          arms: result.summary
            ? {
                R: {
                  emotion: `${result.summary.arms.R.emotionShiftClean}/${result.summary.arms.R.emotionShiftTotal}`,
                  breakup: `${result.summary.arms.R.breakupClean}/${result.summary.arms.R.breakupTotal}`,
                },
                S: {
                  emotion: `${result.summary.arms.S.emotionShiftClean}/${result.summary.arms.S.emotionShiftTotal}`,
                  breakup: `${result.summary.arms.S.breakupClean}/${result.summary.arms.S.breakupTotal}`,
                  mixed: result.summary.arms.S.mixedClean,
                  shutdown: result.summary.arms.S.shutdownClean,
                  holdouts: `${result.summary.arms.S.holdoutClean}/${result.summary.arms.S.holdoutTotal}`,
                },
              }
            : null,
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

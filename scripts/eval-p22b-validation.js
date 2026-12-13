#!/usr/bin/env node
const { runP22bValidation } = require('../lib/parle/eval/p22b/liveValidation')

runP22bValidation(process.argv)
  .then((result) => {
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          candidateId: result.inventory.candidateId,
          candidateHash: result.inventory.candidateHash,
          productionPromptSha: result.inventory.productionPromptSha,
          providerJobs: result.inventory.providerJobs,
          estimate: result.inventory.estimate,
          overlayInspect: result.inventory.overlayInspect,
          jobIds: result.inventory.jobIds,
          actual: result.summary?.actual || null,
          detectorPass: result.summary?.detectorPass,
          detectorTotal: result.summary?.detectorTotal,
          criticalFailCount: result.summary?.criticalFailCount,
        },
        null,
        2,
      ) + '\n',
    )
  })
  .catch((error) => {
    console.error(error.message || error)
    process.exit(error.code === 'EVAL_BUDGET_CLOSED' || error.code === 'P21_FREEZE_MISMATCH' ? 2 : 1)
  })

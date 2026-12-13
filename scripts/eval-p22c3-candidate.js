#!/usr/bin/env node
const { runP22c3Validation } = require('../lib/parle/eval/p22c3/liveValidation')

runP22c3Validation(process.argv)
  .then((result) => {
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          candidateId: result.inventory.candidateId,
          candidateHash: result.inventory.candidateHash,
          previousCandidateSha: result.inventory.previousCandidateSha,
          productionPromptSha: result.inventory.productionPromptSha,
          providerJobs: result.inventory.providerJobs,
          estimate: result.inventory.estimate,
          overlay: result.inventory.overlay,
          composition: result.inventory.composition,
          actual: result.summary?.actual || null,
          families: result.summary?.families || null,
          qualityFailCount: result.summary?.qualityFails?.length,
          criticalFailCount: result.summary?.detectorCriticalFails?.length,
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

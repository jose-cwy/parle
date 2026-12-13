#!/usr/bin/env node
const { runP22a2Candidate } = require('../lib/parle/eval/p22a2/liveCandidate')

runP22a2Candidate(process.argv)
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
          cellIds: result.inventory.cellIds,
          actual: result.summary?.actual || null,
          collapsePass: result.summary?.collapsePass,
          collapseTotal: result.summary?.collapseTotal,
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

#!/usr/bin/env node
/**
 * P2.2-A candidate eval. Overlay only — does not write production prompts.
 *   node scripts/eval-p22a-candidate.js
 *   node scripts/eval-p22a-candidate.js --execute --eval-config=eval.local.json
 */
const { runP22aCandidate } = require('../lib/parle/eval/p22a/liveCandidate')

runP22aCandidate(process.argv)
  .then((result) => {
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          candidateId: result.inventory.candidateId,
          candidateHash: result.inventory.candidateHash,
          previousPromptSha: result.inventory.previousPromptSha,
          productionPromptSha: result.inventory.productionPromptSha,
          providerJobs: result.inventory.providerJobs,
          estimate: result.inventory.estimate,
          cellIds: result.inventory.cellIds,
          actual: result.summary?.actual || null,
          targetFails: result.summary?.targetFails?.map((r) => r.scenarioId) || null,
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

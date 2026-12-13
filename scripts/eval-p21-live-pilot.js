#!/usr/bin/env node
/**
 * P2.1 live GPT-6 Luna pilot. Fail-closed. Dedicated eval.local.json only.
 * Does not load .env.local. Does not edit prompts.
 *
 *   node scripts/eval-p21-live-pilot.js
 *   node scripts/eval-p21-live-pilot.js --execute --eval-config=eval.local.json
 */
const { runP21LivePilot } = require('../lib/parle/eval/p21/livePilot')

runP21LivePilot(process.argv)
  .then((result) => {
    const inv = result.inventory
    process.stdout.write(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          freezeId: inv.freeze.freezeId,
          promptSha: inv.freeze.promptSha,
          datasetSha: inv.freeze.datasetSha,
          modes: inv.modesRepresented,
          cells: inv.cells.map((c) => ({
            id: c.scenarioId,
            mode: c.modeId,
            bypass: c.bypassKind,
            multiTurn: c.multiTurn,
          })),
          providerJobs: inv.providerJobs,
          cannedJobs: inv.cannedJobs,
          estimate: inv.estimate,
          outDir: result.outDir,
          actual: result.summary?.actual || null,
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

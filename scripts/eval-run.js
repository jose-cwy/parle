#!/usr/bin/env node
/**
 * Parlé P2 evaluation harness.
 * Default: dry-run, zero provider calls, no .env.local loading.
 *
 *   node scripts/eval-run.js --pilot
 *   node scripts/eval-run.js --dataset=v1
 *   node scripts/eval-run.js --dataset=legacy --path=direct
 *
 * Paid execution is fail-closed until a dedicated eval.local.json is supplied
 * AND --execute is passed AND a later authorization wires a live complete().
 * This script will not load production credentials.
 */
const { runHarness, parseHarnessArgs, loadConfigFile } = require('../lib/parle/eval/harness')
const { liveComplete } = require('../lib/parle/eval/liveComplete')

const args = parseHarnessArgs(process.argv)
const deps = {}
if (args.execute && args.allowLive && !args.mock) {
  const config = loadConfigFile(args.evalConfig)
  deps.allowLive = true
  deps.complete = (opts) => liveComplete(config.apiKey, opts)
}

runHarness(process.argv, deps)
  .then((result) => {
    const plan = result.plan
    console.log(
      JSON.stringify(
        {
          dryRun: result.dryRun,
          evaluationKind: result.identity.evaluationKind,
          identityFingerprint: result.identity.identityFingerprint,
          applicable: plan.applicable,
          excluded: plan.excluded,
          bypassNoProvider: plan.bypassNoProvider,
          expectedProviderCalls: plan.expectedProviderCalls,
          estimatedInputTokens: plan.estimatedInputTokens,
          estimatedOutputTokens: plan.estimatedOutputTokens,
          estimatedUsdGpt4oMini: plan.estimatedUsdGpt4oMini,
          tokenBasis: plan.tokenBasis,
          files: result.expectedFiles,
        },
        null,
        2,
      ),
    )
  })
  .catch((error) => {
    console.error(error.message || error)
    process.exit(error.code === 'EVAL_BUDGET_CLOSED' || error.code === 'EVAL_NO_PROVIDER' ? 2 : 1)
  })

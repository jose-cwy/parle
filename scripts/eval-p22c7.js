#!/usr/bin/env node
const path = require('path')
const { writeFreeze } = require('../lib/parle/eval/p22c7/freeze')
const { scenarios, developmentSet, holdoutSet, DATASET_ID } = require('../lib/parle/eval/p22c7/dataset')

if (process.argv.includes('--execute')) {
  console.error('P2.2-C7 is offline preparation only. No provider calls. Do not start selector testing.')
  process.exit(2)
}

const outDir = path.join(process.cwd(), 'eval-results', 'p22c7')
const rec = writeFreeze(outDir)
const all = scenarios()
const summary = {
  ok: true,
  providerCalls: 0,
  providerSpendUsd: 0,
  datasetId: DATASET_ID,
  n: all.length,
  development: developmentSet().length,
  holdout: holdoutSet().length,
  datasetSha256: rec.datasetSha256,
  selectorTestingStarted: false,
  outDir,
}
console.log(JSON.stringify(summary, null, 2))

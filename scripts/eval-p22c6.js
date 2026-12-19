#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { verifyFrozenRefs, FROZEN_REFS } = require('../lib/parle/eval/p22c4/liveAblation')
const { verifyFreeze } = require('../lib/parle/eval/p21/livePilot')
const { collectHistoricalCorrections, reviewC5 } = require('../lib/parle/eval/p22c6/offlineReview')
const { AMENDMENT_ID } = require('../lib/parle/eval/p22c6/correctionSemantic1')

if (process.argv.includes('--execute')) {
  console.error('P2.2-C6 is offline only. No provider calls.')
  process.exit(2)
}

const freeze = verifyFreeze()
verifyFrozenRefs()
const historical = collectHistoricalCorrections()
const c5 = reviewC5()
const outDir = path.join(process.cwd(), 'eval-results', 'p22c6')
fs.mkdirSync(outDir, { recursive: true })

const s = c5.filter((r) => r.arm === 'S')
const r = c5.filter((x) => x.arm === 'R')
function cleanCount(rows, pred) {
  const subset = rows.filter(pred)
  return { n: subset.length, clean: subset.filter((x) => x.newClean).length }
}

const summary = {
  task: 'p22c6',
  providerCalls: 0,
  providerSpendUsd: 0,
  amendmentId: AMENDMENT_ID,
  historicalC5Verdict: 'NOT DEMONSTRATED',
  adjudicatedVerdict: 'PROVISIONAL_ORACLE_FEASIBILITY_SUPPORTED',
  freeze: {
    promptSha: freeze.promptSha,
    historicalPromptSha: freeze.historicalPromptSha,
    executedPromptSha: freeze.executedPromptSha,
    executedImplementation: freeze.executedImplementation,
    historicalExecutionReproducible: freeze.historicalExecutionReproducible,
    datasetSha: freeze.datasetSha,
    refs: FROZEN_REFS,
  },
  originalVsAdjudicated: {
    S: {
      originalCorrectionClean: false,
      adjudicatedCorrectionClean: s.find((x) => x.family === 'correction')?.newClean === true,
      emotionShift: cleanCount(s, (x) => x.scenarioId === 'p21-mt-emotion-shift__cross'),
      newUnclean: s.filter((x) => !x.newClean).map((x) => x.plannedId),
    },
    R: {
      emotionShift: cleanCount(r, (x) => x.scenarioId === 'p21-mt-emotion-shift__cross'),
      newUnclean: r.filter((x) => !x.newClean).map((x) => x.plannedId),
    },
  },
  historicalCorrectionCount: historical.length,
}

fs.writeFileSync(path.join(outDir, 'historical-correction.json'), JSON.stringify(historical, null, 2))
fs.writeFileSync(path.join(outDir, 'c5-offline-review.json'), JSON.stringify(c5, null, 2))
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
console.log(JSON.stringify({ ok: true, outDir, providerCalls: 0, ...summary.originalVsAdjudicated }, null, 2))

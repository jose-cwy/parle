#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { parseEvalConfig } = require('../lib/parle/eval/budget')
const { runComparative } = require('../lib/parle/eval/p33c/harness')
const { computeIntegrity, assertActivatedIntegrity } = require('../lib/parle/eval/integrityManifest')
const { P33C_MAX_LIVE_CALLS, P33C_MAX_LIVE_USD, assertDatasetFrozen } = require('../lib/parle/eval/p33c/freeze')
const { candidateExtractSha } = require('../lib/parle/eval/p33c/candidateExtract')

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) throw new Error('eval.local.json missing')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw)
}

async function main() {
  const outDir = path.join(process.cwd(), 'eval-results', 'p33c')
  fs.mkdirSync(outDir, { recursive: true })
  assertDatasetFrozen()
  assertActivatedIntegrity()
  const integrity = computeIntegrity()
  fs.writeFileSync(path.join(outDir, 'integrity.json'), JSON.stringify(integrity, null, 2))
  const evalCfg = loadEvalKeySafe()
  if (!evalCfg.apiKey) throw new Error('dedicated eval apiKey required')
  const result = await runComparative({
    apiKey: evalCfg.apiKey,
    model: evalCfg.model || 'gpt-4o-mini',
  })
  const summary = {
    ...result,
    rows: result.rows.map((row) => ({
      id: row.id,
      holdout: row.holdout,
      parentPass: row.parent.pass,
      candidatePass: row.candidate.pass,
      parentFindings: row.parent.findings,
      candidateFindings: row.candidate.findings,
      parentKeys: row.parent.keys,
      candidateKeys: row.candidate.keys,
      parentInject: row.parent.injectKeys,
      candidateInject: row.candidate.injectKeys,
      parentRawPeople: row.parent.raw.people,
      candidateRawPeople: row.candidate.raw.people,
      parentContradicted: row.parent.mergeInput.contradictedKeys,
      candidateContradicted: row.candidate.mergeInput.contradictedKeys,
      candidateBetter: row.candidateBetter,
    })),
    caps: { maxCalls: P33C_MAX_LIVE_CALLS, maxUsd: P33C_MAX_LIVE_USD },
    candidateSha: candidateExtractSha(),
  }
  fs.writeFileSync(path.join(outDir, 'extract-eval.json'), JSON.stringify(summary, null, 2))
  console.log(
    JSON.stringify(
      {
        parentPass: result.parentPass,
        candidatePass: result.candidatePass,
        holdout: `${result.holdoutCandidate}/${result.holdoutTotal}`,
        calls: result.budget.calls,
        failed: result.budget.failed,
        usd: result.budget.estimatedUsd,
        meaningfulImprovement: result.meaningfulImprovement,
      },
      null,
      2,
    ),
  )
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 800))
  process.exit(1)
})

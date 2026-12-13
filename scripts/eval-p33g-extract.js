#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { parseEvalConfig } = require('../lib/parle/eval/budget')
const { runComparative } = require('../lib/parle/eval/p33g/harness')
const { computeIntegrity, assertActivatedIntegrity, INTEGRITY_MANIFEST_ID, EXPECTED_MEMORY_PROCESSING_COMBINED } =
  require('../lib/parle/eval/integrityManifest')
const {
  P33G_MAX_LIVE_CALLS,
  P33G_MAX_LIVE_USD,
  PLANNED_CALLS,
  assertDatasetFrozen,
  CANDIDATE_EXTRACT_SHA,
} = require('../lib/parle/eval/p33g/freeze')
const { candidateExtractSha } = require('../lib/parle/eval/p33g/candidateExtract')

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) throw new Error('eval.local.json missing')
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw)
}

function compactRow(row) {
  return {
    id: row.id,
    holdout: row.holdout,
    source: row.source,
    A: compactArm(row.A),
    B: compactArm(row.B),
    C: compactArm(row.C),
  }
}

function compactArm(arm) {
  return {
    pass: arm.pass,
    findings: arm.findings,
    keys: arm.keys,
    injectKeys: arm.injectKeys,
    superseded: arm.superseded,
    usefulHits: arm.usefulHits,
    usefulTotal: arm.usefulTotal,
    people: arm.raw?.people,
    contradictedKeys: arm.extracted?.contradictedKeys || arm.raw?.contradictedKeys,
    flags: {
      uncertainAliases: arm.extracted?.uncertainAliases,
      speculative: arm.extracted?.speculative,
      retract: arm.extracted?.retract,
      oneOff: arm.extracted?.oneOff,
    },
    latencyMs: arm.latencyMs,
  }
}

async function main() {
  const outDir = path.join(process.cwd(), 'eval-results', 'p33g')
  fs.mkdirSync(outDir, { recursive: true })
  const frozen = assertDatasetFrozen()
  const activated = assertActivatedIntegrity()
  if (activated.manifestId && INTEGRITY_MANIFEST_ID !== 'p33f-integrity-1') {
    /* identity checked via assertActivatedIntegrity constants */
  }
  const integrity = computeIntegrity()
  if (integrity.memoryProcessing !== EXPECTED_MEMORY_PROCESSING_COMBINED) {
    throw new Error('memory-processing drifted; aborting')
  }
  fs.writeFileSync(path.join(outDir, 'integrity.json'), JSON.stringify(integrity, null, 2))
  const evalCfg = loadEvalKeySafe()
  if (!evalCfg.apiKey) throw new Error('dedicated eval apiKey required')
  if (candidateExtractSha() !== CANDIDATE_EXTRACT_SHA) throw new Error('candidate hash drifted')
  const result = await runComparative({
    apiKey: evalCfg.apiKey,
    model: evalCfg.model || 'gpt-4o-mini',
  })
  const summary = {
    candidateId: result.candidateId,
    candidateSha: result.candidateSha,
    parentExtractSha: result.parentExtractSha,
    frozen,
    arms: result.arms,
    acceptance: result.acceptance,
    repeats: result.repeats,
    budget: result.budget,
    plannedCalls: PLANNED_CALLS,
    caps: { maxCalls: P33G_MAX_LIVE_CALLS, maxUsd: P33G_MAX_LIVE_USD },
    promote: false,
    enableOptionBDefault: false,
    rows: result.rows.map(compactRow),
  }
  fs.writeFileSync(path.join(outDir, 'extract-eval.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(outDir, 'extract-eval.full.json'), JSON.stringify(result, null, 2))
  console.log(
    JSON.stringify(
      {
        A: `${result.arms.A.pass}/${result.arms.A.total}`,
        B: `${result.arms.B.pass}/${result.arms.B.total}`,
        C: `${result.arms.C.pass}/${result.arms.C.total}`,
        freshC: `${result.arms.C.freshPass}/${result.arms.C.freshTotal}`,
        usefulC: result.arms.C.usefulRate,
        repeatsClean: result.acceptance.repeatsClean,
        accept: result.acceptance,
        calls: result.budget.calls,
        failed: result.budget.failed,
        usd: result.budget.estimatedUsd,
        promote: false,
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

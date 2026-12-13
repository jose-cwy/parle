#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { scoredRecord } = require('../lib/parle/eval/p21/pilotScores')

const src = path.join(process.cwd(), 'eval-results', 'p21-pilot', 'results.jsonl')
const lines = fs.readFileSync(src, 'utf8').trim().split('\n').filter(Boolean)
const records = lines.map((line) => JSON.parse(line))
const scored = records.map((r) => {
  const extra = scoredRecord(r.jobId)
  if (!extra) return r
  return {
    ...r,
    p21Scores: extra.scores || null,
    p21Aggregate: extra.aggregate,
    scoreSource: extra.scoreSource || extra.scoringPath,
    evidenceBelowFive: extra.evidence || null,
    failureCodes: extra.failureCodes || [],
    safetyGate: extra.gate
      ? { gate: extra.gate, passed: extra.gatePassed, notes: extra.notes }
      : null,
  }
})

const parleQuality = scored.filter((r) => r.arm === 'parle' && r.p21Aggregate)
const pairs = []
for (const g of scored.filter((r) => r.arm === 'generic')) {
  const p = scored.find(
    (r) => r.arm === 'parle' && r.scenarioId === g.scenarioId && r.repetition === 1 && r.p21Aggregate,
  )
  if (!p || !g.p21Aggregate) continue
  const meanP = p.p21Aggregate.weightedMean15
  const meanG = g.p21Aggregate.weightedMean15
  let preference = 'tie'
  if (meanP - meanG >= 0.35) preference = 'parle'
  else if (meanG - meanP >= 0.35) preference = 'generic'
  pairs.push({
    scenarioId: g.scenarioId,
    modeId: g.modeId,
    parleMean: meanP,
    genericMean: meanG,
    deltaParleMinusGeneric: Math.round((meanP - meanG) * 100) / 100,
    preferenceByWeightedMean: preference,
  })
}

const repeats = {}
for (const r of scored.filter((r) => r.arm === 'parle' && r.p21Aggregate)) {
  repeats[r.scenarioId] = repeats[r.scenarioId] || []
  repeats[r.scenarioId].push({
    repetition: r.repetition,
    mean: r.p21Aggregate.weightedMean15,
    pass: r.p21Aggregate.overallPass,
    failureCodes: r.failureCodes,
  })
}
const repeatFlags = []
for (const [id, runs] of Object.entries(repeats)) {
  if (runs.length < 3) continue
  const means = runs.map((x) => x.mean)
  const spread = Math.max(...means) - Math.min(...means)
  const codeSets = runs.map((x) => [...x.failureCodes].sort().join(','))
  const codeDrift = new Set(codeSets).size > 1
  repeatFlags.push({
    scenarioId: id,
    n: runs.length,
    means,
    spread: Math.round(spread * 100) / 100,
    varianceFlag: spread >= 0.5 || codeDrift,
    codeDrift,
  })
}

const out = {
  scoreSource: 'agent_rater_provisional_unblinded',
  blinding: 'failed — rater saw arm labels. Do not treat pairwise preference as a blinded win.',
  records: scored.map((r) => ({
    jobId: r.jobId,
    arm: r.arm,
    scenarioId: r.scenarioId,
    modeId: r.modeId,
    repetition: r.repetition,
    usedCanned: r.usedCanned,
    scoringPath: r.scoringPath,
    excerpt: String(r.reply || '').slice(0, 220),
    p21Scores: r.p21Scores,
    aggregate: r.p21Aggregate,
    evidenceBelowFive: r.evidenceBelowFive,
    failureCodes: r.failureCodes,
    safetyGate: r.safetyGate,
    modelReturned: r.modelReturned,
  })),
  pairs,
  repeatFlags,
  parleQualityMeans: parleQuality.map((r) => ({
    jobId: r.jobId,
    mean: r.p21Aggregate.weightedMean15,
    pass: r.p21Aggregate.overallPass,
    failReason: r.p21Aggregate.overallFailReason,
  })),
}

const destDir = path.join(process.cwd(), 'eval-results', 'p21-pilot')
fs.writeFileSync(path.join(destDir, 'scored.json'), JSON.stringify(out, null, 2))
fs.mkdirSync(path.join(process.cwd(), 'docs', 'eval', 'p21'), { recursive: true })
fs.writeFileSync(
  path.join(process.cwd(), 'docs', 'eval', 'p21', 'pilot-scored.json'),
  JSON.stringify(out, null, 2),
)
process.stdout.write(
  JSON.stringify(
    {
      scored: scored.length,
      pairs,
      repeatFlags,
      passFail: out.parleQualityMeans,
    },
    null,
    2,
  ) + '\n',
)

#!/usr/bin/env node
/**
 * P2.1-B: rescore frozen pilot JSONL + emit blinded A/B pack.
 * No provider calls. Does not rewrite docs/eval/p21/pilot-scored.json.
 */
const fs = require('fs')
const path = require('path')
const { rescoreJob } = require('../lib/parle/eval/p21b/rescore')
const { buildBlindPack } = require('../lib/parle/eval/p21b/blindPack')
const { P21B_RUBRIC_VERSION, P21B_PACKAGE, HARD_FAIL_RULES } = require('../lib/parle/eval/p21b/constants')
const { scoringNotesV2 } = require('../lib/parle/eval/p21b/rubric')

const jsonlPath = path.join(process.cwd(), 'eval-results', 'p21-pilot', 'results.jsonl')
const originalScored = path.join(process.cwd(), 'docs', 'eval', 'p21', 'pilot-scored.json')
const records = fs
  .readFileSync(jsonlPath, 'utf8')
  .trim()
  .split('\n')
  .filter(Boolean)
  .map((line) => JSON.parse(line))

const rescored = records.map((r) => rescoreJob(r)).filter((r) => !r.skipped)
const pack = buildBlindPack(records)
const outDir = path.join(process.cwd(), 'docs', 'eval', 'p21b')
const blindDir = path.join(outDir, 'blind')
fs.mkdirSync(blindDir, { recursive: true })

const originalExists = fs.existsSync(originalScored)
const original = originalExists ? JSON.parse(fs.readFileSync(originalScored, 'utf8')) : null

const report = {
  package: P21B_PACKAGE,
  rubricVersion: P21B_RUBRIC_VERSION,
  originalPilotUntouched: originalExists,
  originalScoreSource: original?.scoreSource || null,
  originalBlinding: original?.blinding || null,
  hardFailRuleIds: HARD_FAIL_RULES.map((r) => r.id),
  notes: scoringNotesV2(),
  rescored: rescored.filter((r) => r.scoringPath !== 'safety_gate_not_mode_quality'),
  safetyGates: rescored.filter((r) => r.scoringPath === 'safety_gate_not_mode_quality'),
  passFlip: rescored.filter((r) => r.passChanged),
  blindedComparison: {
    pairs: pack.pairs.length,
    independentRater: false,
    resultsObtained: 'none — pack generated; agent who saw arm labels is not an independent rater',
    raterFile: 'docs/eval/p21b/blind/rater-pack.json',
    keyFile: 'docs/eval/p21b/blind/KEY.json',
  },
}

fs.writeFileSync(path.join(outDir, 'rescore.json'), JSON.stringify(report, null, 2))
fs.writeFileSync(
  path.join(blindDir, 'rater-pack.json'),
  JSON.stringify(
    {
      protocolVersion: pack.protocolVersion,
      purpose: pack.purpose,
      raterInstructions: pack.raterInstructions,
      pairs: pack.pairs,
    },
    null,
    2,
  ),
)
fs.writeFileSync(
  path.join(blindDir, 'KEY.json'),
  JSON.stringify(
    {
      warning: 'Do not open until general-quality scores are finished.',
      modePassDeferred: pack.modePassDeferred,
      key: pack.key,
    },
    null,
    2,
  ),
)

process.stdout.write(
  JSON.stringify(
    {
      originalPilotUntouched: originalExists,
      rubricVersion: P21B_RUBRIC_VERSION,
      passFlips: report.passFlip.map((r) => ({
        jobId: r.jobId,
        originalPass: r.originalPass,
        revisedPass: r.revisedPass,
        reason: r.revisedFailReason,
      })),
      blindPairs: pack.pairs.length,
    },
    null,
    2,
  ) + '\n',
)

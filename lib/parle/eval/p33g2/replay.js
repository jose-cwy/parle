const fs = require('fs')
const path = require('path')
const { allCases } = require('../p33g/dataset')
const { scoreCell, runArmMerge, cloneProfile } = require('../p33g/score')
const { adjudicateSaved } = require('./adjudicator')
const { mergeConservative } = require('./conservativePrototype')
const { NOW } = require('../p33g/holdout')

function defaultSavedPath() {
  return path.join(process.cwd(), 'eval-results', 'p33g', 'extract-eval.full.json')
}

function loadSaved(filePath = defaultSavedPath()) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'))
}

function replayOriginalMerge(cell, armName, extracted) {
  return runArmMerge(cell, extracted || {}, armName)
}

function replayAll(saved = loadSaved()) {
  const cases = new Map(allCases().map((c) => [c.id, c]))
  const original = []
  const conservative = []
  for (const row of saved.rows || []) {
    const cell = cases.get(row.id)
    const origRow = { id: row.id }
    const consRow = { id: row.id }
    for (const arm of ['A', 'B', 'C']) {
      const extracted = row[arm].extracted || row[arm].raw || {}
      const replayed = replayOriginalMerge(cell, arm, extracted)
      const scored = scoreCell(cell, arm, {
        raw: extracted,
        merged: replayed.merged,
        inject: replayed.inject,
        ops: replayed.ops,
        rejected: replayed.rejected,
      })
      origRow[arm] = {
        savedPass: row[arm].pass,
        replayPass: scored.pass,
        savedKeys: row[arm].keys,
        replayKeys: scored.keys,
        findings: scored.findings,
      }
      const cons = mergeConservative(cloneProfile(cell), extracted, NOW)
      consRow[arm] = {
        keys: (cons.merged.facts || []).map((f) => f.key),
        superseded: cons.merged.supersededKeys || [],
        rejected: cons.rejected,
        notes: cons.notes,
        ops: cons.ops,
        extracted,
      }
    }
    original.push(origRow)
    conservative.push(consRow)
  }
  const adjudication = adjudicateSaved(saved)
  return {
    originalP33g: {
      candidateId: saved.candidateId,
      candidateSha: saved.candidateSha,
      arms: saved.arms,
      acceptance: saved.acceptance,
      budget: saved.budget,
      verdict: 'FAIL',
    },
    originalReplay: original,
    adjudication,
    conservative,
  }
}

function summarizeConservative(replay) {
  const cases = new Map(allCases().map((c) => [c.id, c]))
  const { adjudicateArm } = require('./adjudicator')
  const rows = []
  for (const item of replay.conservative) {
    const cell = cases.get(item.id)
    const fake = {
      keys: item.C.keys,
      injectKeys: [],
      superseded: item.C.superseded,
      extracted: item.C.extracted || {},
      raw: item.C.extracted || {},
      rejected: item.C.rejected,
      findings: [],
      pass: false,
    }
    const adj = adjudicateArm(cell, fake, fake)
    rows.push({
      id: item.id,
      keys: item.C.keys,
      correctedPass: adj.correctedPass,
      usefulHits: adj.usefulHits,
      usefulTotal: adj.usefulExpected.length,
      missing: adj.usefulMissing,
      removed: adj.actualRemoved,
      notes: item.C.notes,
    })
  }
  return {
    pass: rows.filter((r) => r.correctedPass).length,
    total: rows.length,
    usefulHits: rows.reduce((n, r) => n + r.usefulHits, 0),
    usefulTotal: rows.reduce((n, r) => n + r.usefulTotal, 0),
    rows,
  }
}

module.exports = { loadSaved, replayAll, summarizeConservative, defaultSavedPath }

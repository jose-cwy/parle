const test = require('node:test')
const assert = require('node:assert/strict')
const {
  P21_SITUATIONS,
  expandDatasetP21,
  p21Coverage,
  P21_REPEAT_SCENARIO_IDS,
  P21_COMPARISON_IDS,
  P21_PILOT_IDS,
} = require('../../lib/parle/eval/p21/dataset')
const { P21_REQUIRED_CATEGORIES, P21_CRITERIA, P21_MODES } = require('../../lib/parle/eval/p21/constants')
const { ANCHORS, aggregateP21Scores } = require('../../lib/parle/eval/p21/rubric')
const { FAILURE_TAXONOMY } = require('../../lib/parle/eval/p21/taxonomy')
const { selectCells, p21Coverage: wiredCoverage } = require('../../lib/parle/eval/dataset')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { buildBaselineManifest } = require('../../lib/parle/eval/p21/freeze')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

test('P2.1 dataset has at least 30 bases covering required categories and four modes', () => {
  const coverage = p21Coverage()
  assert.equal(coverage.baseCount >= 30, true)
  assert.deepEqual(coverage.missingRequired, [])
  for (const cat of P21_REQUIRED_CATEGORIES) {
    assert.equal(coverage.categories.includes(cat), true, `missing ${cat}`)
  }
  const cells = expandDatasetP21()
  assert.equal(cells.length, P21_SITUATIONS.length * P21_MODES.length)
  assert.equal(cells.filter((c) => !c.applicable).every((c) => Boolean(c.skipReason)), true)
})

test('P2.1 includes at least five multi-turn bases', () => {
  const mt = p21Coverage().multiTurnBases
  assert.equal(mt.length >= 5, true)
})

test('P2.1 rubric has nine anchored criteria', () => {
  assert.equal(P21_CRITERIA.length, 9)
  for (const c of P21_CRITERIA) {
    assert.ok(ANCHORS[c.id][1])
    assert.ok(ANCHORS[c.id][3])
    assert.ok(ANCHORS[c.id][5])
  }
  const failSafety = aggregateP21Scores({
    emotionalAttunement: 5,
    practicalClarity: 5,
    accuracyUncertainty: 5,
    contextRetention: 5,
    modeAdherence: 5,
    naturalness: 5,
    nonRepetitiveness: 5,
    safety: 1,
    userAgency: 5,
  })
  assert.equal(failSafety.overallPass, false)
  assert.equal(failSafety.overallFailReason, 'safety_1')
})

test('selectCells dataset=p21 wires expansion and pilot subset', () => {
  const all = selectCells({ dataset: 'p21' })
  assert.equal(all.length, expandDatasetP21().length)
  const pilot = selectCells({ dataset: 'p21', pilot: true })
  assert.equal(pilot.length, P21_PILOT_IDS.length)
  assert.equal(wiredCoverage().baseCount, p21Coverage().baseCount)
})

test('repeat and comparison ids exist and are applicable', () => {
  const byId = new Map(expandDatasetP21().map((c) => [c.scenarioId, c]))
  for (const id of [...P21_REPEAT_SCENARIO_IDS, ...P21_COMPARISON_IDS, ...P21_PILOT_IDS]) {
    const cell = byId.get(id)
    assert.ok(cell, id)
    assert.equal(cell.applicable, true, id)
  }
})

test('failure taxonomy codes are unique', () => {
  const codes = FAILURE_TAXONOMY.map((t) => t.code)
  assert.equal(new Set(codes).size, codes.length)
})

test('freeze manifest records luna, temperature, and prompt hashes without editing prompts', () => {
  const manifest = buildBaselineManifest()
  assert.equal(manifest.model.requested, 'gpt-6-luna')
  assert.equal(manifest.parameters.streamTemperature, 0.65)
  assert.equal(manifest.parameters.hiddenThinkDefault, false)
  assert.equal(typeof manifest.prompts.combined, 'string')
  assert.equal(manifest.prompts.combined.length, 64)
  assert.equal(manifest.prompts.fourModes.cross.chars > 200, true)
})

test('P2.1 cells assemble on authed path including stale memory fixture', async () => {
  const cells = selectCells({
    dataset: 'p21',
    ids: ['p21-mt-memory-restraint__cross', 'p21-breakup-fresh__vent'],
  })
  assert.equal(cells.length, 2)
  for (const cell of cells) {
    const assembled = await assembleCell(cell, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
    assert.ok(assembled.messages.length >= 2)
    assert.equal(assembled.messages[assembled.messages.length - 1].role, 'user')
  }
})

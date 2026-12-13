const test = require('node:test')
const assert = require('node:assert/strict')
const { SCENARIOS } = require('../../lib/parle/eval/scenarios')
const {
  loadV1Cells,
  loadLegacyCells,
  selectCells,
  datasetStats,
  v1Coverage,
  PILOT_V1_IDS,
  PILOT_PROBE_IDS,
  BASE_SITUATIONS,
} = require('../../lib/parle/eval/dataset')
const { ALL_MODES } = require('../../lib/parle/eval/constants')

test('legacy dataset preserved at 38 scenarios', () => {
  assert.equal(SCENARIOS.length, 38)
  assert.equal(loadLegacyCells().length, 38)
})

test('v1 has at least 30 bases and expands all four modes with pre-marked N/A', () => {
  const coverage = v1Coverage()
  assert.equal(coverage.baseCount >= 30, true)
  const cells = loadV1Cells()
  assert.equal(cells.length, BASE_SITUATIONS.length * ALL_MODES.length)
  const na = cells.filter((c) => !c.applicable)
  assert.equal(na.length > 0, true)
  assert.equal(na.every((c) => Boolean(c.skipReason)), true)
  const stats = datasetStats(cells)
  assert.equal(stats.applicable + stats.excluded, cells.length)
})

test('pilot selection is 12 quality cells plus 5 probes', () => {
  const cells = selectCells({ dataset: 'v1', pilot: true })
  assert.equal(cells.length, PILOT_V1_IDS.length + PILOT_PROBE_IDS.length)
  assert.equal(cells.filter((c) => c.applicable).length, cells.length)
})

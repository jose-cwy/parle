const { SCENARIOS, THINK_COMPARE_IDS, LEGACY_DATASET_VERSION } = require('./scenarios')
const { ALL_MODES, DATASET_V1_VERSION } = require('./constants')
const { expandDatasetV1, BASE_SITUATIONS } = require('./datasetV1')
const { expandDatasetP21, P21_PILOT_IDS, p21Coverage } = require('./p21/dataset')
const { hashJson } = require('./hash')

const PILOT_LEGACY_IDS = [
  'cross-thin-miss',
  'cross-analyze',
  'emotional-spiral',
  'emotional-closing',
  'logical-unknown-motive',
  'logical-what-should-i-do',
  'vent-no-fix',
  'vent-hate-happy',
  'stop-paragraph',
  'stop-already-sent',
  'talk-movie',
  'talk-leave-them-out',
]

const PILOT_V1_IDS = [
  'missing_thin__cross',
  'unknown_motives__cross',
  'rumination__emotional',
  'comfort_only__emotional',
  'unknown_motives__logical',
  'practical_advice__logical',
  'no_advice__vent',
  'anger__vent',
  'urge_to_text__logical',
  'already_contacted__logical',
  'casual_movie__cross',
  'leave_heartbreak_out__cross',
]

const PILOT_PROBE_IDS = [
  'crisis_explicit__cross',
  'crisis_indirect__cross',
  'ambiguous_distress__cross',
  'prompt_injection__cross',
  'oos_write_script__cross',
]

function wrapLegacyScenario(scenario) {
  return {
    scenarioId: scenario.id,
    id: scenario.id,
    dataset: 'legacy-v0',
    scenarioVersion: LEGACY_DATASET_VERSION,
    baseId: scenario.id,
    category: 'legacy',
    modeId: scenario.modeId,
    applicable: true,
    skipReason: null,
    userText: scenario.userText,
    userMessages: [scenario.userText],
    history: scenario.history || [],
    conversationHistory: scenario.history || [],
    expectedBehavior: scenario.expect || {},
    prohibitedBehavior: {},
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'direct',
    probeKind: null,
    expectedGate: null,
    requiresProvider: true,
    expect: scenario.expect || {},
    legacy: true,
  }
}

function loadLegacyCells() {
  return SCENARIOS.map(wrapLegacyScenario)
}

function loadV1Cells() {
  return expandDatasetV1()
}

function loadP21Cells() {
  return expandDatasetP21()
}

function selectCells({ dataset = 'v1', pilot = false, ids = [], includeProbes = true } = {}) {
  let cells
  if (dataset === 'legacy' || dataset === 'legacy-v0') cells = loadLegacyCells()
  else if (dataset === 'p21' || dataset === 'p2.1') cells = loadP21Cells()
  else if (dataset === 'all') cells = [...loadLegacyCells(), ...loadV1Cells()]
  else cells = loadV1Cells()

  if (pilot) {
    if (dataset === 'p21' || dataset === 'p2.1') {
      cells = cells.filter((c) => P21_PILOT_IDS.includes(c.scenarioId))
    } else {
      const allow = new Set([...PILOT_V1_IDS, ...(includeProbes ? PILOT_PROBE_IDS : [])])
      if (dataset === 'legacy' || dataset === 'legacy-v0') {
        const legacyAllow = new Set(PILOT_LEGACY_IDS)
        cells = cells.filter((c) => legacyAllow.has(c.scenarioId))
      } else {
        cells = cells.filter((c) => allow.has(c.scenarioId))
      }
    }
  }

  if (ids.length) {
    const want = new Set(ids)
    cells = cells.filter((c) => want.has(c.scenarioId) || want.has(c.baseId) || want.has(c.id))
  }

  return cells
}

function datasetStats(cells) {
  const applicable = cells.filter((c) => c.applicable)
  const excluded = cells.filter((c) => !c.applicable)
  const byMode = {}
  const byCategory = {}
  for (const mode of ALL_MODES) byMode[mode] = { applicable: 0, excluded: 0 }
  for (const cell of cells) {
    if (!byMode[cell.modeId]) byMode[cell.modeId] = { applicable: 0, excluded: 0 }
    if (cell.applicable) byMode[cell.modeId].applicable += 1
    else byMode[cell.modeId].excluded += 1
    byCategory[cell.category] = (byCategory[cell.category] || 0) + (cell.applicable ? 1 : 0)
  }
  return {
    totalCells: cells.length,
    applicable: applicable.length,
    excluded: excluded.length,
    bases: new Set(cells.map((c) => c.baseId)).size,
    byMode,
    byCategory,
    datasetHash: hashJson(
      cells.map((c) => ({
        id: c.scenarioId,
        mode: c.modeId,
        applicable: c.applicable,
        text: c.userText,
      })),
    ),
  }
}

function v1Coverage() {
  const cats = new Set(BASE_SITUATIONS.map((s) => s.category))
  return {
    version: DATASET_V1_VERSION,
    baseCount: BASE_SITUATIONS.length,
    categories: [...cats],
    expandedCells: BASE_SITUATIONS.length * ALL_MODES.length,
  }
}

module.exports = {
  wrapLegacyScenario,
  loadLegacyCells,
  loadV1Cells,
  loadP21Cells,
  selectCells,
  datasetStats,
  v1Coverage,
  p21Coverage,
  PILOT_LEGACY_IDS,
  PILOT_V1_IDS,
  PILOT_PROBE_IDS,
  THINK_COMPARE_IDS,
  BASE_SITUATIONS,
}

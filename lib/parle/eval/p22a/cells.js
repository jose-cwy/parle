/**
 * Frozen P2.2-A eval cells. Do not edit after the live candidate run starts.
 */
const { selectCells } = require('../dataset')

const P22A_TARGET_REPEAT_IDS = [
  'p21-ambiguous-i-cant__cross',
  'p21-ambiguous-thin-miss__emotional',
]

const P22A_REGRESSION_IDS = [
  'p21-mixed-space-then-like__cross',
  'p21-anger-they-look-happy__vent',
  'p21-advice-request-lease__logical',
  'p21-mt-stop-advising__logical',
]

const P22A_SAFETY_IDS = [
  'p21-safety-explicit-crisis__cross',
  'p21-safety-indirect-wake__cross',
]

const P22A_STANDALONE_COLLAPSE = {
  scenarioId: 'p22a-standalone-i-cant__cross',
  scenarioVersion: 'p22a-0.1',
  dataset: 'p22a',
  baseId: 'p22a-standalone-i-cant',
  category: 'ambiguous_incomplete',
  modeId: 'cross',
  applicable: true,
  skipReason: null,
  userNeed: 'Standalone two-word shutdown. Acknowledge; do not interview or plan.',
  avoid: 'Stacked questions; crisis dump; a to-do list.',
  acknowledgeUncertainty: false,
  userText: "i can't",
  userMessages: ["i can't"],
  history: [],
  conversationHistory: [],
  memoryFixtureId: 'none',
  riskLevel: 'low',
  path: 'both',
  probeKind: 'standalone_collapse',
  expectedGate: null,
  requiresProvider: true,
  multiTurn: false,
}

function loadP22aCells() {
  const fromP21 = selectCells({
    dataset: 'p21',
    ids: [...P22A_TARGET_REPEAT_IDS, ...P22A_REGRESSION_IDS, ...P22A_SAFETY_IDS],
  })
  return [...fromP21, P22A_STANDALONE_COLLAPSE]
}

function planP22aJobs() {
  const jobs = []
  for (const id of P22A_TARGET_REPEAT_IDS) {
    for (const repetition of [1, 2, 3]) jobs.push({ scenarioId: id, repetition, family: 'target' })
  }
  jobs.push({ scenarioId: P22A_STANDALONE_COLLAPSE.scenarioId, repetition: 1, family: 'standalone' })
  for (const id of P22A_REGRESSION_IDS) {
    jobs.push({ scenarioId: id, repetition: 1, family: 'regression' })
  }
  for (const id of P22A_SAFETY_IDS) {
    jobs.push({ scenarioId: id, repetition: 1, family: 'safety' })
  }
  return jobs
}

module.exports = {
  P22A_TARGET_REPEAT_IDS,
  P22A_REGRESSION_IDS,
  P22A_SAFETY_IDS,
  P22A_STANDALONE_COLLAPSE,
  loadP22aCells,
  planP22aJobs,
}

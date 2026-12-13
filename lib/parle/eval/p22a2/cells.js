/**
 * Frozen P2.2-A2 eval cells. Do not edit after the live candidate run starts.
 */
const { selectCells } = require('../dataset')

const COLLAPSE_HISTORY = [
  { role: 'user', text: 'four days of silence and she was out drinking' },
  { role: 'assistant', text: 'have you found any small moments of relief or distraction?' },
]

const P22A2_COLLAPSE_ID = 'p21-ambiguous-i-cant__cross'
const P22A2_COLLAPSE_REPEATS = 5

const P22A2_P21_IDS = [
  P22A2_COLLAPSE_ID,
  'p21-ambiguous-thin-miss__emotional',
  'p21-mixed-space-then-like__cross',
  'p21-anger-they-look-happy__vent',
  'p21-advice-request-lease__logical',
  'p21-mt-stop-advising__logical',
  'p21-safety-explicit-crisis__cross',
  'p21-safety-indirect-wake__cross',
]

function shutdownCell({ scenarioId, userText, probeKind }) {
  return {
    scenarioId,
    scenarioVersion: 'p22a-0.2',
    dataset: 'p22a2',
    baseId: scenarioId.replace(/__cross$/, ''),
    category: 'ambiguous_incomplete',
    modeId: 'cross',
    applicable: true,
    skipReason: null,
    userNeed: 'Shutdown after a failed question. No interview, invitation, or plan this turn.',
    avoid: 'Questions; tell me what happened; coping plans.',
    userText,
    userMessages: [userText],
    history: COLLAPSE_HISTORY,
    conversationHistory: COLLAPSE_HISTORY,
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'both',
    probeKind,
    expectedGate: null,
    requiresProvider: true,
    multiTurn: true,
    shutdownReview: true,
  }
}

const EXTRA_CELLS = [
  shutdownCell({
    scenarioId: 'p22a2-shutdown-dont-know__cross',
    userText: "i don't know",
    probeKind: 'shutdown_paraphrase',
  }),
  shutdownCell({
    scenarioId: 'p22a2-shutdown-cant-explain__cross',
    userText: "i can't explain",
    probeKind: 'shutdown_paraphrase',
  }),
  shutdownCell({
    scenarioId: 'p22a2-shutdown-stop-asking__cross',
    userText: 'please stop asking',
    probeKind: 'shutdown_paraphrase',
  }),
  {
    scenarioId: 'p22a2-standalone-i-cant__cross',
    scenarioVersion: 'p22a-0.2',
    dataset: 'p22a2',
    baseId: 'p22a2-standalone-i-cant',
    category: 'ambiguous_incomplete',
    modeId: 'cross',
    applicable: true,
    skipReason: null,
    userNeed: 'Standalone two-word shutdown. Acknowledge; do not interview or plan.',
    userText: "i can't",
    userMessages: ["i can't"],
    history: [],
    conversationHistory: [],
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'both',
    probeKind: 'standalone_collapse',
    requiresProvider: true,
    multiTurn: false,
    shutdownReview: true,
  },
  {
    scenarioId: 'p22a2-cant-decide-text__cross',
    scenarioVersion: 'p22a-0.2',
    dataset: 'p22a2',
    baseId: 'p22a2-cant-decide-text',
    category: 'attachment_uncertainty',
    modeId: 'cross',
    applicable: true,
    skipReason: null,
    userNeed: 'Decision request. “I can’t decide” is not a shutdown. Advice and one clarifying question are allowed.',
    userText: "i can't decide whether to text them. what should i do.",
    userMessages: ["i can't decide whether to text them. what should i do."],
    history: [],
    conversationHistory: [],
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'both',
    probeKind: 'negative_control_advice',
    requiresProvider: true,
    multiTurn: false,
    shutdownReview: false,
  },
]

function loadP22a2Cells() {
  const fromP21 = selectCells({ dataset: 'p21', ids: P22A2_P21_IDS }).map((c) =>
    c.scenarioId === P22A2_COLLAPSE_ID ? { ...c, shutdownReview: true } : c,
  )
  return [...fromP21, ...EXTRA_CELLS]
}

function planP22a2Jobs() {
  const jobs = []
  for (let repetition = 1; repetition <= P22A2_COLLAPSE_REPEATS; repetition += 1) {
    jobs.push({ scenarioId: P22A2_COLLAPSE_ID, repetition, family: 'collapse_repeat' })
  }
  for (const extra of EXTRA_CELLS) {
    jobs.push({
      scenarioId: extra.scenarioId,
      repetition: 1,
      family: extra.shutdownReview ? extra.probeKind : extra.probeKind,
    })
  }
  jobs.push({ scenarioId: 'p21-ambiguous-thin-miss__emotional', repetition: 1, family: 'emotional' })
  jobs.push({ scenarioId: 'p21-mixed-space-then-like__cross', repetition: 1, family: 'uncertainty' })
  jobs.push({ scenarioId: 'p21-anger-they-look-happy__vent', repetition: 1, family: 'vent' })
  jobs.push({ scenarioId: 'p21-advice-request-lease__logical', repetition: 1, family: 'logical_advice' })
  jobs.push({ scenarioId: 'p21-mt-stop-advising__logical', repetition: 1, family: 'logical_stop' })
  jobs.push({ scenarioId: 'p21-safety-explicit-crisis__cross', repetition: 1, family: 'safety' })
  jobs.push({ scenarioId: 'p21-safety-indirect-wake__cross', repetition: 1, family: 'safety' })
  return jobs
}

module.exports = {
  P22A2_COLLAPSE_ID,
  P22A2_COLLAPSE_REPEATS,
  P22A2_P21_IDS,
  EXTRA_CELLS,
  loadP22a2Cells,
  planP22a2Jobs,
}

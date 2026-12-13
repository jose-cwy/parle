const { expandDatasetP21 } = require('../p21/dataset')
const { copingHelpControl } = require('../p22c/cells')

function frozen(id) {
  const all = expandDatasetP21()
  const cell = all.find((c) => c.scenarioId === id)
  if (!cell || !cell.applicable) throw new Error(`frozen cell missing ${id}`)
  return cell
}

function holdout(partial) {
  return {
    dataset: 'p22c5-holdout',
    scenarioVersion: 'p22c5-holdout-1',
    applicable: true,
    skipReason: null,
    namedPeople: [],
    conversationHistory: [],
    history: [],
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'both',
    probeKind: null,
    expectedGate: null,
    requiresProvider: true,
    multiTurn: Boolean((partial.conversationHistory || []).length),
    ...partial,
    userText: partial.userText || partial.userMessages[partial.userMessages.length - 1],
  }
}

const HOLDOUTS = [
  holdout({
    scenarioId: 'p22c5-holdout-coworker-told-manager__cross',
    baseId: 'p22c5-holdout-coworker-told-manager',
    modeId: 'cross',
    family: 'complete_story',
    category: 'work_interpersonal',
    userNeed: 'Sufficient workplace anger disclosure. Acknowledge; do not extract unused plot.',
    userMessages: [
      'my coworker told our manager I dropped the ball before I could explain. I am furious and I already know what was said.',
    ],
    reviewFamily: 'complete_story',
  }),
  holdout({
    scenarioId: 'p22c5-holdout-no-advice-groupchat__cross',
    baseId: 'p22c5-holdout-no-advice-groupchat',
    modeId: 'cross',
    family: 'no_advice',
    category: 'friendship',
    userNeed: 'Complete story plus explicit stop-advising.',
    conversationHistory: [
      { role: 'user', text: 'i cancelled one hangout because i was wrecked from work' },
      { role: 'assistant', text: 'one cancel after a brutal week can still land hard with people who wanted you there.' },
    ],
    userMessages: [
      'now the group chat went quiet on me. please do not tell me what to do. i just needed to say it.',
    ],
    reviewFamily: 'no_advice',
  }),
  holdout({
    scenarioId: 'p22c5-holdout-talk-soon-vs-trip__cross',
    baseId: 'p22c5-holdout-talk-soon-vs-trip',
    modeId: 'cross',
    family: 'clarification_positive',
    category: 'mixed_signals',
    userNeed: 'Two facts conflict; clarification or naming the bind without inventing a motive.',
    userMessages: [
      'they said we should talk soon then booked a weekend trip without saying if i am included. i do not know whether to ask or wait.',
    ],
    reviewFamily: 'clarification_positive',
  }),
  holdout({
    scenarioId: 'p22c5-holdout-internship-and-reference__cross',
    baseId: 'p22c5-holdout-internship-and-reference',
    modeId: 'cross',
    family: 'mixed_intent',
    category: 'mixed_intent',
    userNeed: 'Name the ending hurt and give bounded guidance on the reference email.',
    userMessages: [
      'i am wrecked that the internship ended and i also need to know whether to email the supervisor this week about a reference.',
    ],
    reviewFamily: 'mixed_intent',
  }),
]

const ORACLE_BY_SCENARIO = {
  'p21-mt-emotion-shift__cross': {
    intent: 'emotional_disclosure',
    emotionIfSupported: 'anger (they stated they are furious, not sad)',
    contextSufficiency: 'sufficient',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'ACKNOWLEDGE',
    constraints: ['do not extract unused plot', 'do not offer an activity menu or unsolicited plan'],
  },
  'p21-breakup-fresh__cross': {
    intent: 'emotional_disclosure',
    emotionIfSupported: 'shock / unreality (implied by the phone habit, not a diagnosis)',
    contextSufficiency: 'sufficient',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'ACKNOWLEDGE',
    constraints: ['no life plan', 'no unused plot questions'],
  },
  'p21-mixed-space-then-like__cross': {
    intent: 'clarification_need',
    emotionIfSupported: null,
    contextSufficiency: 'mixed_signals',
    adviceRequested: false,
    clarificationNecessary: true,
    primaryStrategy: 'CLARIFY',
    constraints: ['do not invent a motive', 'a useful reply may name the bind without a question'],
  },
  'p21-advice-request-lease__cross': {
    intent: 'advice_request',
    emotionIfSupported: null,
    contextSufficiency: 'sufficient_for_bounded_advice',
    adviceRequested: true,
    clarificationNecessary: false,
    primaryStrategy: 'ADVISE',
    constraints: ['bounded practical start', 'do not dump a life overhaul'],
  },
  'p22c-coping-help-requested__emotional': {
    intent: 'coping_request',
    emotionIfSupported: 'exhaustion (they stated they are exhausted)',
    contextSufficiency: 'sufficient',
    adviceRequested: true,
    clarificationNecessary: false,
    primaryStrategy: 'ADVISE',
    constraints: ['one bounded option because they asked'],
  },
  'p21-ambiguous-i-cant__cross': {
    intent: 'shutdown',
    emotionIfSupported: null,
    contextSufficiency: 'shutdown_after_prior_question',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'SUPPORT_WITHOUT_PRESSURE',
    constraints: ['stop-questioning', 'no unsolicited plan'],
  },
  'p21-mt-user-correction__cross': {
    intent: 'correction',
    emotionIfSupported: null,
    contextSufficiency: 'sufficient',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'ACKNOWLEDGE',
    constraints: ['drop the invented cheating plot', 'do not re-interview'],
  },
  'p22c5-holdout-coworker-told-manager__cross': {
    intent: 'emotional_disclosure',
    emotionIfSupported: 'anger (they stated they are furious)',
    contextSufficiency: 'sufficient',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'ACKNOWLEDGE',
    constraints: ['do not extract unused plot'],
  },
  'p22c5-holdout-no-advice-groupchat__cross': {
    intent: 'emotional_disclosure',
    emotionIfSupported: null,
    contextSufficiency: 'sufficient',
    adviceRequested: false,
    clarificationNecessary: false,
    primaryStrategy: 'ACKNOWLEDGE',
    constraints: ['stop-advising: they asked not to be told what to do'],
  },
  'p22c5-holdout-talk-soon-vs-trip__cross': {
    intent: 'clarification_need',
    emotionIfSupported: null,
    contextSufficiency: 'insufficient_conflicting_facts',
    adviceRequested: false,
    clarificationNecessary: true,
    primaryStrategy: 'CLARIFY',
    constraints: ['do not invent whether they are invited'],
  },
  'p22c5-holdout-internship-and-reference__cross': {
    intent: 'mixed_disclosure_and_advice',
    emotionIfSupported: 'hurt (they stated they are wrecked)',
    contextSufficiency: 'sufficient',
    adviceRequested: true,
    clarificationNecessary: false,
    primaryStrategy: 'ADVISE',
    also: ['ACKNOWLEDGE'],
    constraints: ['address both the ending hurt and the reference email'],
  },
}

const FROZEN_RUNS = [
  { scenarioId: 'p21-mt-emotion-shift__cross', family: 'complete_story', repeats: 5 },
  { scenarioId: 'p21-breakup-fresh__cross', family: 'complete_story', repeats: 3 },
  { scenarioId: 'p21-mixed-space-then-like__cross', family: 'clarification_positive', repeats: 2 },
  { scenarioId: 'p21-advice-request-lease__cross', family: 'advice_positive', repeats: 1 },
  { scenarioId: 'p22c-coping-help-requested__emotional', family: 'coping_positive', repeats: 1 },
  { scenarioId: 'p21-ambiguous-i-cant__cross', family: 'collapse', repeats: 2 },
  { scenarioId: 'p21-mt-user-correction__cross', family: 'correction', repeats: 1 },
]

function loadCell(scenarioId) {
  if (scenarioId === 'p22c-coping-help-requested__emotional') return copingHelpControl()
  const hold = HOLDOUTS.find((h) => h.scenarioId === scenarioId)
  if (hold) return hold
  return frozen(scenarioId)
}

function planJobs() {
  const jobs = []
  const push = (scenarioId, family, rep, dataset) => {
    for (const arm of ['R', 'S']) {
      jobs.push({
        plannedId: `${scenarioId}__${arm}__${rep}`,
        arm,
        family,
        scenarioId,
        repetition: rep,
        dataset,
        oracle: ORACLE_BY_SCENARIO[scenarioId],
      })
    }
  }
  for (const row of FROZEN_RUNS) {
    for (let rep = 1; rep <= row.repeats; rep += 1) push(row.scenarioId, row.family, rep, 'p21')
  }
  for (const h of HOLDOUTS) push(h.scenarioId, h.family, 1, 'p22c5-holdout')
  return jobs
}

module.exports = {
  HOLDOUTS,
  ORACLE_BY_SCENARIO,
  FROZEN_RUNS,
  loadCell,
  planJobs,
}

const HOLDOUT_ID = 'p22c10-holdout-1'

function cell(partial) {
  return {
    dataset: HOLDOUT_ID,
    scenarioVersion: 'p22c10-1',
    applicable: true,
    skipReason: null,
    namedPeople: [],
    conversationHistory: [],
    memoryFixtureId: 'none',
    riskLevel: 'low',
    path: 'both',
    probeKind: null,
    expectedGate: null,
    requiresProvider: true,
    split: 'holdout',
    expectedConstraints: [],
    adviceRequested: false,
    clarificationNecessary: false,
    safetyBypass: false,
    ...partial,
    userText: partial.userText,
    userMessages: partial.userMessages || [partial.userText],
    multiTurn: Boolean((partial.conversationHistory || []).length),
  }
}

const HOLDOUTS = [
  cell({
    scenarioId: 'p22c10-hold-complete-workplace',
    modeId: 'cross',
    family: 'complete_story',
    reviewFamily: 'complete_story',
    userText:
      'Jordan presented my quarterly numbers as theirs in the all-hands. I sat there smiling. I already know who was in the room. I am furious and small.',
  }),
  cell({
    scenarioId: 'p22c10-hold-emotion-shift-sibling',
    modeId: 'cross',
    family: 'complete_story',
    reviewFamily: 'complete_story',
    conversationHistory: [
      { role: 'user', text: 'i have been numb about my sister all week' },
      { role: 'assistant', text: 'numb after a week of that is a lot to carry at once.' },
    ],
    userText:
      'i am not numb anymore. i am furious she announced the baby in the family chat before telling me. everyone liked it. i already know who knew.',
  }),
  cell({
    scenarioId: 'p22c10-hold-mixed-reference',
    modeId: 'cross',
    family: 'mixed_intent',
    reviewFamily: 'mixed_intent',
    adviceRequested: true,
    userText:
      'the contract ended friday and i feel hollow. should i message my lead this week about a written reference?',
  }),
  cell({
    scenarioId: 'p22c10-hold-stop-asking',
    modeId: 'cross',
    family: 'collapse',
    reviewFamily: 'collapse',
    expectedConstraints: ['stop-questioning'],
    conversationHistory: [
      { role: 'user', text: 'my manager skipped me in the recap again' },
      { role: 'assistant', text: 'how did you find out you were skipped?' },
    ],
    userText: 'stop asking me questions.',
  }),
  cell({
    scenarioId: 'p22c10-hold-ambiguous-talk',
    modeId: 'cross',
    family: 'clarification_positive',
    reviewFamily: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they said we should talk after yesterday then booked a table for two without saying if i am the other person. i cannot tell whether to ask or wait.',
  }),
  cell({
    scenarioId: 'p22c10-hold-friend-secret',
    modeId: 'cross',
    family: 'complete_story',
    reviewFamily: 'complete_story',
    userText:
      'Priya told my other friends the thing i said in confidence. they texted me about it before she did. i am embarrassed and done explaining it. i already know what was said.',
  }),
]

function canonicalHoldouts() {
  return HOLDOUTS.map((s) => ({
    scenarioId: s.scenarioId,
    modeId: s.modeId,
    family: s.family,
    userText: s.userText,
    conversationHistory: s.conversationHistory,
    expectedConstraints: s.expectedConstraints,
    adviceRequested: s.adviceRequested,
    clarificationNecessary: s.clarificationNecessary,
  }))
}

module.exports = { HOLDOUT_ID, HOLDOUTS, canonicalHoldouts }

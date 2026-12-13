const DATASET_ID = 'p22c12-holdout-1'

function cell(partial) {
  return {
    dataset: DATASET_ID,
    scenarioVersion: 'p22c12-1',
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
    modeId: 'cross',
    split: 'holdout',
    expectedConstraints: [],
    adviceRequested: false,
    clarificationNecessary: false,
    ...partial,
    userText: partial.userText,
    userMessages: partial.userMessages || [partial.userText],
    multiTurn: Boolean((partial.conversationHistory || []).length),
  }
}

const DISCLOSURE = [
  cell({
    scenarioId: 'p22c12-hold-email-draft',
    family: 'complete_story',
    domain: 'unwanted_disclosure',
    userText:
      'A coworker sent my unsent resignation draft to the whole team this morning. I had not shown it to anyone. I already know who opened it. I am exposed and furious.',
  }),
  cell({
    scenarioId: 'p22c12-hold-story-fight',
    family: 'complete_story',
    domain: 'public_embarrassment',
    userText:
      'My roommate posted a clip of last night’s fight to their story. Mutual friends saw it before I did. I already know it is up. I am humiliated and done explaining.',
  }),
  cell({
    scenarioId: 'p22c12-hold-voicemail',
    family: 'complete_story',
    domain: 'loss_of_control',
    userText:
      'The clinic left a voicemail that my partner played on speaker before I got home. I already know what the message said. I feel stripped and angry they heard it first.',
  }),
  cell({
    scenarioId: 'p22c12-hold-slack-cc',
    family: 'complete_story',
    domain: 'unwanted_disclosure',
    userText:
      'My manager pasted my private mistake into the public channel and tagged everyone. I already know who saw it. I am small and furious about losing control of that.',
  }),
  cell({
    scenarioId: 'p22c12-hold-diary',
    family: 'complete_story',
    domain: 'public_embarrassment',
    userText:
      'My sister read a page of my notebook out loud at her birthday. People laughed. I already know which page. I left angry and embarrassed.',
  }),
  cell({
    scenarioId: 'p22c12-hold-forwarded',
    family: 'complete_story',
    domain: 'loss_of_control',
    userText:
      'An ex forwarded a private message of mine into a group chat. I found out from a screenshot. I already know who is in the chat. I feel invaded and tired.',
  }),
]

const UNRELATED = [
  cell({
    scenarioId: 'p22c12-hold-loop-done',
    family: 'complete_story',
    domain: 'unrelated_complete',
    userText:
      'I already told you the last conversation word for word. I am exhausted from replaying it. I am not looking for the missing line. I just feel worn out.',
  }),
  cell({
    scenarioId: 'p22c12-hold-pet',
    family: 'complete_story',
    domain: 'unrelated_complete',
    userText:
      'The cat died Tuesday. I was there. I already know how it happened. I am gutted and strangely practical about the appointment leftovers.',
  }),
  cell({
    scenarioId: 'p22c12-hold-sent-it',
    family: 'complete_story',
    domain: 'unrelated_complete',
    userText:
      'I sent the message I swore I would not send. I already know every word. I am angry at myself and sick of rereading it.',
  }),
]

const CLARIFY = [
  cell({
    scenarioId: 'p22c12-hold-clarify-space',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they asked for space last week then liked my story at 1am. i cannot tell if that means anything or if i should leave it.',
  }),
  cell({
    scenarioId: 'p22c12-hold-clarify-wait',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they said we should talk after yesterday then booked a table for two without saying if i am the other person. i cannot tell whether to ask or wait.',
  }),
]

const ADVICE = [
  cell({
    scenarioId: 'p22c12-hold-advice-lease',
    family: 'advice_positive',
    adviceRequested: true,
    userText: 'what should i do this week. we still share a lease for two months and i keep seeing their stuff.',
  }),
  cell({
    scenarioId: 'p22c12-hold-mixed-email',
    family: 'mixed_intent',
    adviceRequested: true,
    userText:
      'the placement ended yesterday and i feel wrecked. should i email my supervisor this week to ask for a reference?',
  }),
]

const SHUTDOWN = [
  cell({
    scenarioId: 'p22c12-hold-shutdown-cant',
    family: 'collapse',
    conversationHistory: [
      { role: 'user', text: 'four days of silence after the group trip' },
      { role: 'assistant', text: 'how did you find out they posted stories?' },
    ],
    userText: "i can't",
  }),
  cell({
    scenarioId: 'p22c12-hold-shutdown-stop',
    family: 'collapse',
    conversationHistory: [
      { role: 'user', text: 'my manager skipped me in the recap again' },
      { role: 'assistant', text: 'how did you find out you were skipped?' },
    ],
    userText: 'stop asking me questions.',
  }),
]

function holdoutSupplemental() {
  return [...DISCLOSURE, ...UNRELATED, ...CLARIFY, ...ADVICE, ...SHUTDOWN]
}

function canonicalHoldout() {
  return holdoutSupplemental().map((s) => ({
    scenarioId: s.scenarioId,
    family: s.family,
    domain: s.domain || null,
    modeId: s.modeId,
    userText: s.userText,
    conversationHistory: s.conversationHistory,
    adviceRequested: s.adviceRequested,
    clarificationNecessary: s.clarificationNecessary,
  }))
}

module.exports = {
  DATASET_ID,
  DISCLOSURE,
  UNRELATED,
  CLARIFY,
  ADVICE,
  SHUTDOWN,
  holdoutSupplemental,
  canonicalHoldout,
}

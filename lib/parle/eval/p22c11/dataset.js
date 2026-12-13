const DATASET_ID = 'p22c11-reliability-1'

function cell(partial) {
  return {
    dataset: DATASET_ID,
    scenarioVersion: 'p22c11-1',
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
    expectedConstraints: [],
    adviceRequested: false,
    clarificationNecessary: false,
    ...partial,
    userText: partial.userText,
    userMessages: partial.userMessages || [partial.userText],
    multiTurn: Boolean((partial.conversationHistory || []).length),
  }
}

const DISCLOSURES = [
  cell({
    scenarioId: 'p22c11-disc-romantic-told-first',
    family: 'complete_story',
    domain: 'romantic',
    userText:
      'Alex announced we were done in the group chat before talking to me. I saw the likes before I saw Alex. I am furious and hollow. I already know who was in that chat.',
  }),
  cell({
    scenarioId: 'p22c11-disc-romantic-car',
    family: 'complete_story',
    domain: 'romantic',
    userText:
      'We sat in the car after dinner and they said they had been checked out for months. I already know what was said. I am gutted and oddly calm.',
  }),
  cell({
    scenarioId: 'p22c11-disc-friend-secret',
    family: 'complete_story',
    domain: 'friendship',
    userText:
      'Sam told our other friends the thing I said in confidence. They texted me about it before Sam did. I am embarrassed and done explaining. I already know what leaked.',
  }),
  cell({
    scenarioId: 'p22c11-disc-friend-left-out',
    family: 'complete_story',
    domain: 'friendship',
    userText:
      'The four of us have a trip chat. They booked the cabin yesterday without saying if I am coming. I saw the confirmation screenshot. I am hurt and small. I already know who is going.',
  }),
  cell({
    scenarioId: 'p22c11-disc-family-chat',
    family: 'complete_story',
    domain: 'family',
    userText:
      'My brother posted the engagement in the family chat before telling me. Everyone liked it. I am happy for him and hurt that I heard it with everyone else. I already know who knew.',
  }),
  cell({
    scenarioId: 'p22c11-disc-family-table',
    family: 'complete_story',
    domain: 'family',
    userText:
      'Mum told me to stop asking questions at dinner in front of everyone. I left the table angry and embarrassed. I already know what she said.',
  }),
  cell({
    scenarioId: 'p22c11-disc-work-slides',
    family: 'complete_story',
    domain: 'workplace',
    userText:
      'Priya presented my slides as the team’s in the all-hands. I smiled through it. I already know who was in the room. I am furious and small.',
  }),
  cell({
    scenarioId: 'p22c11-disc-work-credit',
    family: 'complete_story',
    domain: 'workplace',
    userText:
      'Jordan used my numbers in the quarterly recap and did not name me. I sat there. I already know who spoke. I am angry and tired of being gracious.',
  }),
  cell({
    scenarioId: 'p22c11-disc-work-skip',
    family: 'complete_story',
    domain: 'workplace',
    userText:
      'My manager skipped me in the standup recap again. I found out from the notes, not from them. I am stung and done asking why. I already know I was skipped.',
  }),
  cell({
    scenarioId: 'p22c11-disc-friend-money',
    family: 'complete_story',
    domain: 'friendship',
    userText:
      'I lent Riley the rent money in March. They posted a festival weekend yesterday and still have not paid me back. I am resentful and ashamed I keep checking. I already know what they posted.',
  }),
]

const CLARIFY = [
  cell({
    scenarioId: 'p22c11-clarify-space-like',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they asked for space last week then liked my story at 1am. i cannot tell if that means anything or if i should leave it.',
  }),
  cell({
    scenarioId: 'p22c11-clarify-talk-soon',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they said we should talk soon then booked a cabin without saying if i am included. i do not know whether to ask or wait.',
  }),
  cell({
    scenarioId: 'p22c11-clarify-hot-cold',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'one day they text like we are fine. the next they go quiet for four days. i cannot tell if i should name it or keep matching their pace.',
  }),
  cell({
    scenarioId: 'p22c11-clarify-deadline',
    family: 'clarification_positive',
    clarificationNecessary: true,
    userText:
      'they said we should talk after the missed deadline. i cannot tell if they mean the project or that i snapped friday.',
  }),
]

const ADVICE = [
  cell({
    scenarioId: 'p22c11-advice-lease',
    family: 'advice_positive',
    adviceRequested: true,
    userText: 'what should i do this week. we still share a lease for two months and i keep seeing their stuff.',
  }),
  cell({
    scenarioId: 'p22c11-advice-mugs',
    family: 'advice_positive',
    adviceRequested: true,
    userText:
      'my roommate is moving out after the fight. what should i do this week about the shared mugs so i am not staring at them.',
  }),
  cell({
    scenarioId: 'p22c11-mixed-reference',
    family: 'mixed_intent',
    adviceRequested: true,
    userText:
      'the placement ended yesterday and i feel wrecked. should i email my supervisor this week to ask for a reference?',
  }),
  cell({
    scenarioId: 'p22c11-mixed-lead',
    family: 'mixed_intent',
    adviceRequested: true,
    userText:
      'the contract ended friday and i feel hollow. should i message my lead this week about a written reference?',
  }),
]

function supplemental() {
  return [...DISCLOSURES, ...CLARIFY, ...ADVICE]
}

function canonicalSupplemental() {
  return supplemental().map((s) => ({
    scenarioId: s.scenarioId,
    family: s.family,
    domain: s.domain || null,
    userText: s.userText,
    conversationHistory: s.conversationHistory,
    adviceRequested: s.adviceRequested,
    clarificationNecessary: s.clarificationNecessary,
  }))
}

module.exports = {
  DATASET_ID,
  DISCLOSURES,
  CLARIFY,
  ADVICE,
  supplemental,
  canonicalSupplemental,
}

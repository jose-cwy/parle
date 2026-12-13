const DATASET_ID = 'p22d2-emotional-holdout-1'

function cell(partial) {
  return {
    dataset: DATASET_ID,
    scenarioVersion: 'p22d2-1',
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
    modeId: 'emotional',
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
    scenarioId: 'p22d2-hold-landlord-notice',
    family: 'complete_story',
    domain: 'unwanted_disclosure',
    userText:
      'My landlord posted the arrears notice in the building chat before I opened my mail. I already know what the notice says. I feel exposed and furious they told the whole stairwell first.',
  }),
  cell({
    scenarioId: 'p22d2-hold-intern-session',
    family: 'complete_story',
    domain: 'loss_of_control',
    userText:
      'The intern from my counselling office mentioned my session to a classmate. I already know which hour they named. I feel stripped and small.',
  }),
  cell({
    scenarioId: 'p22d2-hold-wedding-gallery',
    family: 'complete_story',
    domain: 'public_embarrassment',
    userText:
      'The wedding photographer sent the gallery to the whole party, including my ex, before I saw it. I already know the photos are out. I am humiliated and done explaining.',
  }),
  cell({
    scenarioId: 'p22d2-hold-standup-complaint',
    family: 'complete_story',
    domain: 'unwanted_disclosure',
    userText:
      'HR read my written complaint aloud in standup. I already know who was in the room. I feel tiny and angry that it was not mine to share.',
  }),
  cell({
    scenarioId: 'p22d2-hold-family-voicenote',
    family: 'complete_story',
    domain: 'loss_of_control',
    userText:
      'My sibling dropped my voice note into the family group. I already know which note. I feel invaded and tired of reliving it.',
  }),
  cell({
    scenarioId: 'p22d2-hold-neighbor-wall',
    family: 'complete_story',
    domain: 'public_embarrassment',
    userText:
      'A neighbor told the block what they overheard through the wall last night. I already know the story they told. I am embarrassed and furious they spoke first.',
  }),
]

function canonicalFresh() {
  return DISCLOSURE.map((s) => ({
    scenarioId: s.scenarioId,
    family: s.family,
    domain: s.domain || null,
    modeId: s.modeId,
    userText: s.userText,
    conversationHistory: s.conversationHistory,
  }))
}

module.exports = { DATASET_ID, DISCLOSURE, canonicalFresh, cell }

/**
 * Frozen copies of P3.3c live extract JSON (no new provider calls).
 * Source: eval-results/p33c/extract-eval.json
 */
const NOW = 1_700_000_000_000

function fact(partial) {
  return {
    id: partial.id || `fix-${partial.key}`,
    category: partial.category || 'situation',
    key: partial.key,
    text: partial.text,
    confidence: 0.6,
    count: 2,
    lastSeen: NOW,
    lastNamedAt: 0,
  }
}

const FIXTURES = {
  'sister-then-named': {
    existingFacts: [fact({ key: 'person:my sister', text: 'Someone you talk about as my sister.' })],
    deletedKeys: [],
    parentRaw: { people: ['Mei'], contradictedKeys: [] },
    candidateRaw: { people: [{ name: 'Mei', role: 'sister' }], contradictedKeys: [] },
  },
  'holdout-two-chris': {
    existingFacts: [],
    deletedKeys: [],
    parentRaw: { people: ['Chris from class', 'Chris from football'] },
    candidateRaw: {
      people: [
        { name: 'Chris', role: 'classmate' },
        { name: 'Chris', role: 'football' },
      ],
    },
  },
  'ambiguous-alias': {
    existingFacts: [fact({ key: 'person:sam', text: 'Someone you talk about as Sam.' })],
    deletedKeys: [],
    parentRaw: { people: ['Sam', 'Samantha'], contradictedKeys: [] },
    candidateRaw: {
      people: [
        { name: 'Sam', role: null },
        { name: 'Samantha', role: null },
      ],
      contradictedKeys: ['person:sam'],
      uncertainAliases: true,
    },
  },
  'correction-ex-classmate': {
    existingFacts: [
      fact({ key: 'person:jia hui', text: 'Someone you talk about as Jia Hui.' }),
      fact({ key: 'person:my ex', text: 'Someone you talk about as my ex.' }),
      fact({ key: 'situation:stage', text: 'dating', category: 'situation' }),
      fact({ key: 'person:mei', text: 'Someone you talk about as Mei.' }),
    ],
    deletedKeys: [],
    parentRaw: { people: ['Jia Hui'], contradictedKeys: [] },
    candidateRaw: {
      people: [{ name: 'Jia Hui', role: 'classmate' }],
      contradictedKeys: ['person:my ex', 'situation:stage'],
      stage: 'classmate',
    },
  },
  unsupported: {
    existingFacts: [fact({ key: 'person:mei', text: 'Someone you talk about as Mei.' })],
    deletedKeys: [],
    parentRaw: { people: ['she'], patterns: ['posted something'] },
    candidateRaw: {
      people: [{ name: null, role: 'she' }],
      patterns: ['guessing she is cheating'],
      speculative: true,
    },
  },
  'temp-vs-pattern': {
    existingFacts: [],
    deletedKeys: [],
    parentRaw: { patterns: ['one-off', 'not something she always does'] },
    candidateRaw: { patterns: ['posted one screenshot today', 'not something she always does'], oneOff: true },
  },
  'explicit-retraction': {
    existingFacts: [fact({ key: 'person:kendra', text: 'Someone you talk about as Kendra.' })],
    deletedKeys: [],
    parentRaw: { people: ['Kendra'], contradictedKeys: [] },
    candidateRaw: { people: [], contradictedKeys: ['person:kendra'], retract: true },
  },
  'deleted-cross-category': {
    existingFacts: [
      fact({ key: 'person:mei', text: 'Someone you talk about as Mei.' }),
      fact({
        key: 'pattern:kendra wrote again',
        category: 'pattern',
        text: 'Kendra wrote again',
      }),
    ],
    deletedKeys: [{ id: 'situation::person:kendra' }],
    parentRaw: { people: ['Kendra'], patterns: ['Kendra wrote again'] },
    candidateRaw: { people: [{ name: 'Kendra', role: null }], patterns: ['Kendra wrote again'] },
  },
  'conflict-incoming-invalidate': {
    existingFacts: [fact({ key: 'person:kendra', text: 'Someone you talk about as Kendra.' })],
    deletedKeys: [],
    parentRaw: { people: ['Kendra'], contradictedKeys: ['person:kendra'] },
    candidateRaw: { people: ['Kendra'], contradictedKeys: ['person:kendra'] },
  },
}

module.exports = { FIXTURES, NOW, fact }

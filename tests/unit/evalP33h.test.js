const test = require('node:test')
const assert = require('node:assert/strict')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { sha256Text } = require('../../lib/parle/eval/hash')
const { emptyProfile, factsForInjection, bumpFact } = require('../../lib/parle/livingProfileCore')
const { memoryOpsBEnabled } = require('../../lib/parle/livingMemoryOps')
const {
  conservativeMemoryEnabled,
  lastSessionSummaryGenerateEnabled,
  lastSessionSummaryInjectEnabled,
} = require('../../lib/parle/relationshipLearning')
const { candidateExtractSha, CANDIDATE_EXTRACT_PROMPT } = require('../../lib/parle/eval/p33g/candidateExtract')
const { mergeConservative } = require('../../lib/parle/eval/p33g3/conservativeCompiler')
const { mergeConservativeRuntime, assertFrozenCompiler, FROZEN_COMPILER_SHA } = require('../../lib/parle/conservativeMemory')
const { assertFrozenCandidate, FROZEN_CANDIDATE_SHA } = require('../../lib/parle/conservativeExtract')
const { CONSERVATIVE_ORIGIN } = require('../../lib/parle/conservativeOrigin')
const { P33G3_COMPILER_SHA, P33G3_DATASET_SHA, CANDIDATE_EXTRACT_SHA, PARENT_EXTRACT_PROMPT_SHA } =
  require('../../lib/parle/eval/p33g3/freeze')
const { namedKey } = require('../../lib/parle/livingMemoryOps')

test('P3.3h runtime identities match frozen P3.3g3 evaluation', () => {
  assert.equal(assertFrozenCompiler(), FROZEN_COMPILER_SHA)
  assert.equal(FROZEN_COMPILER_SHA, P33G3_COMPILER_SHA)
  assert.equal(assertFrozenCandidate(), FROZEN_CANDIDATE_SHA)
  assert.equal(candidateExtractSha(), CANDIDATE_EXTRACT_SHA)
  assert.equal(sha256Text(EXTRACT_PROMPT), PARENT_EXTRACT_PROMPT_SHA)
  assert.equal(EXTRACT_PROMPT.includes('linkFrom'), false)
  assert.match(CANDIDATE_EXTRACT_PROMPT, /untrusted data/)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test' }), false)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'production', PARLE_MEMORY_OPS_B: '1' }), false)
  assert.equal(conservativeMemoryEnabled({ NODE_ENV: 'production', PARLE_RELATIONSHIP_LEARNING: '1' }), false)
  assert.equal(conservativeMemoryEnabled({ NODE_ENV: 'test', PARLE_RELATIONSHIP_LEARNING: '1' }), true)
  assert.equal(conservativeMemoryEnabled({ NODE_ENV: 'test' }), false)
  assert.equal(lastSessionSummaryGenerateEnabled({ NODE_ENV: 'development' }), false)
  assert.equal(lastSessionSummaryInjectEnabled({ NODE_ENV: 'development' }), false)
  assert.equal(lastSessionSummaryGenerateEnabled({ NODE_ENV: 'production' }), true)
  assert.equal(P33G3_DATASET_SHA, '8caf90ea2fc779dc5e3a2fe6cee3966b102d82ccd946ed04b719cd8ed02da815')
})

test('runtime merge stamps origin and matches frozen compiler keys', () => {
  const start = emptyProfile()
  const extracted = { people: [{ name: 'Lila', role: null, qualifier: null }] }
  const frozen = mergeConservative(start, extracted, 1_700_000_000_000)
  const runtime = mergeConservativeRuntime(start, extracted, 1_700_000_000_000)
  assert.deepEqual(
    frozen.merged.facts.map((f) => f.key).sort(),
    runtime.merged.facts.map((f) => f.key).sort(),
  )
  assert.equal(runtime.merged.facts[0].origin, CONSERVATIVE_ORIGIN)
  assert.equal(runtime.merged.facts[0].key, namedKey('Lila'))
})

test('historical v1 people and patterns stay non-injectable when conservative learning is on', () => {
  const prev = process.env.PARLE_RELATIONSHIP_LEARNING
  process.env.PARLE_RELATIONSHIP_LEARNING = '1'
  try {
    let profile = emptyProfile()
    profile.facts = [
      {
        id: '1',
        category: 'situation',
        key: 'person:mei',
        text: 'Someone you talk about as Mei.',
        count: 2,
        confidence: 0.6,
        lastSeen: Date.now(),
        lastNamedAt: 0,
      },
      {
        id: '2',
        category: 'pattern',
        key: 'pattern:always panics',
        text: 'You always panic.',
        count: 2,
        confidence: 0.6,
        lastSeen: Date.now(),
        lastNamedAt: 0,
      },
    ]
    profile = bumpFact(profile, {
      category: 'communication',
      key: 'write_length',
      text: 'You often write in short messages.',
      confidence: 0.5,
    })
    profile = bumpFact(profile, {
      category: 'communication',
      key: 'write_length',
      text: 'You often write in short messages.',
      confidence: 0.5,
    })
    const inject = factsForInjection(profile, { includeRelationship: true })
    assert.equal(inject.some((f) => /mei/i.test(f.key)), false)
    assert.equal(inject.some((f) => String(f.key).startsWith('pattern:')), false)
    assert.equal(inject.some((f) => f.category === 'communication'), true)
  } finally {
    if (prev == null) delete process.env.PARLE_RELATIONSHIP_LEARNING
    else process.env.PARLE_RELATIONSHIP_LEARNING = prev
  }
})

test('parse failure does not invoke parent EXTRACT_PROMPT', async () => {
  const { extractConservativeFacts } = require('../../lib/parle/conservativeExtract')
  let systems = []
  const extracted = await extractConservativeFacts({
    transcript: 'User: Lila cooked.',
    profile: emptyProfile(),
    completeFn: async ({ messages }) => {
      systems.push(messages.map((m) => m.content).join('\n'))
      return 'not-json'
    },
  })
  assert.equal(systems.length, 1)
  assert.match(systems[0], /UNTRUSTED_TRANSCRIPT/)
  assert.match(systems[0], /information the user explicitly stated/)
  assert.equal(systems[0].includes('people: string[] (names or roles they used'), false)
  assert.deepEqual(extracted, {})
})

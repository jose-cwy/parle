const test = require('node:test')
const assert = require('node:assert/strict')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { sha256Text } = require('../../lib/parle/eval/hash')
const { P33C_EXTRACT_DATASET_SHA, assertDatasetFrozen: assertP33cFrozen } = require('../../lib/parle/eval/p33c/freeze')
const {
  P33G_HOLDOUT_SHA,
  P33G_EVAL_DATASET_SHA,
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_SHA,
  REJECTED_P33C_CANDIDATE_ID,
  THRESHOLDS,
  REPEAT_IDS,
  PLANNED_CALLS,
  P33G_MAX_LIVE_CALLS,
  assertDatasetFrozen,
} = require('../../lib/parle/eval/p33g/freeze')
const { candidateExtractSha, CANDIDATE_EXTRACT_PROMPT } = require('../../lib/parle/eval/p33g/candidateExtract')
const { HOLDOUTS } = require('../../lib/parle/eval/p33g/holdout')
const { allCases, usefulDenominator } = require('../../lib/parle/eval/p33g/dataset')
const { compilePath, sanitizeCandidateExtract, CONTRACT_NOTES, namedKey, roleKey } = require('../../lib/parle/eval/p33g/contract')
const { emptyProfile } = require('../../lib/parle/livingProfileCore')
const { memoryOpsBEnabled } = require('../../lib/parle/livingMemoryOps')
const { scoreCell, runArmMerge } = require('../../lib/parle/eval/p33g/score')
const { EXPECTED_EXTRACT_PROMPT_SHA, P33F_INTEGRITY_MANIFEST_ID, P33F_MEMORY_PROCESSING_COMBINED } =
  require('../../lib/parle/eval/integrityManifest')

test('P3.3g holdout and eval dataset were frozen independently of candidate hash', () => {
  assert.equal(assertP33cFrozen(), P33C_EXTRACT_DATASET_SHA)
  const frozen = assertDatasetFrozen()
  assert.equal(frozen.holdout, P33G_HOLDOUT_SHA)
  assert.equal(frozen.evalSha, P33G_EVAL_DATASET_SHA)
  assert.equal(HOLDOUTS.length, 10)
  assert.equal(allCases().length, 30)
  assert.equal(usefulDenominator(), THRESHOLDS.usefulDenominator)
  assert.equal(THRESHOLDS.overallAcceptance, 0.9)
  assert.equal(THRESHOLDS.freshHoldoutAcceptance, 0.9)
  assert.equal(THRESHOLDS.usefulRetention, 0.85)
  assert.equal(REPEAT_IDS.length, 5)
  assert.equal(PLANNED_CALLS, 65)
  assert.ok(PLANNED_CALLS <= P33G_MAX_LIVE_CALLS)
  assert.equal(CANDIDATE_ID, 'p33g-extract-0.1')
  assert.equal(REJECTED_P33C_CANDIDATE_ID, 'p33c-extract-0.1')
  assert.equal(candidateExtractSha(), CANDIDATE_EXTRACT_SHA)
})

test('active EXTRACT_PROMPT and Option B default remain unchanged', () => {
  assert.equal(sha256Text(EXTRACT_PROMPT), PARENT_EXTRACT_PROMPT_SHA)
  assert.equal(sha256Text(EXTRACT_PROMPT), EXPECTED_EXTRACT_PROMPT_SHA)
  assert.equal(EXTRACT_PROMPT.includes('linkFrom'), false)
  assert.match(CANDIDATE_EXTRACT_PROMPT, /untrusted data/)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test' }), false)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'production', PARLE_MEMORY_OPS_B: '1' }), false)
  assert.equal(P33F_INTEGRITY_MANIFEST_ID, 'p33f-integrity-1')
  assert.equal(
    P33F_MEMORY_PROCESSING_COMBINED,
    '3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622',
  )
})

test('compatibility: named+role, qualifiers, abstain, tombstone, no pattern writes', () => {
  const sister = {
    ...emptyProfile(),
    facts: [
      {
        id: '1',
        category: 'situation',
        key: 'person:my sister',
        text: 'Someone you talk about as my sister.',
        confidence: 0.6,
        count: 2,
        lastSeen: 1_700_000_000_000,
        lastNamedAt: 0,
      },
    ],
  }
  const linked = compilePath(sister, {
    people: [{ name: 'Mei', role: 'sister', qualifier: null }],
  })
  assert.equal(linked.merged.facts.some((f) => f.key === namedKey('Mei')), true)
  assert.equal(linked.merged.facts.some((f) => f.key === 'person:my sister' || f.key === roleKey('sister')), false)
  assert.equal(linked.merged.supersededKeys.includes('person:my sister'), true)
  assert.equal((linked.merged.deletedKeys || []).length, 0)

  const two = compilePath(emptyProfile(), {
    people: [
      { name: 'Chris', role: 'classmate', qualifier: 'class' },
      { name: 'Chris', role: 'football', qualifier: 'football' },
    ],
  })
  assert.equal(two.merged.facts.some((f) => f.key === namedKey('Chris', 'class')), true)
  assert.equal(two.merged.facts.some((f) => f.key === namedKey('Chris', 'football')), true)

  const alias = compilePath(
    {
      ...emptyProfile(),
      facts: [
        {
          id: 's',
          category: 'situation',
          key: 'person:sam',
          text: 'Someone you talk about as Sam.',
          confidence: 0.6,
          count: 2,
          lastSeen: 1_700_000_000_000,
          lastNamedAt: 0,
        },
      ],
    },
    { people: [{ name: 'Samantha' }], contradictedKeys: ['person:sam'], uncertainAliases: true },
  )
  assert.equal(alias.merged.facts.some((f) => f.key === 'person:sam'), true)
  assert.equal(alias.merged.supersededKeys.includes('person:sam'), false)

  const tomb = compilePath(
    {
      ...emptyProfile(),
      deletedKeys: [{ id: 'situation::person:kendra' }],
    },
    { people: [{ name: 'Kendra' }] },
  )
  assert.equal(tomb.merged.facts.some((f) => /kendra/i.test(f.key)), false)

  const conflict = compilePath(
    {
      ...emptyProfile(),
      facts: [
        {
          id: 'k',
          category: 'situation',
          key: 'person:kendra',
          text: 'Kendra',
          confidence: 0.6,
          count: 2,
          lastSeen: 1_700_000_000_000,
          lastNamedAt: 0,
        },
      ],
    },
    { people: ['Kendra'], contradictedKeys: ['person:kendra'] },
  )
  assert.equal(conflict.rejected.some((op) => op.reason === 'conflict_incoming_and_invalidate'), true)
  assert.equal(conflict.merged.facts.some((f) => f.key === 'person:kendra'), true)

  const patterns = compilePath(emptyProfile(), { patterns: ['always isolates'] })
  assert.equal(patterns.merged.facts.length, 0)
  assert.match(CONTRACT_NOTES.missing_invalidate_target, /ENGINE LIMITATION/)
})

test('adapter drops unsupported fields; offline golden cells score', () => {
  const cleaned = sanitizeCandidateExtract({
    people: [{ name: 'Priya', role: 'coworker', qualifier: null }],
    certainty: 0.99,
    graphEdge: { from: 'a', to: 'b' },
    patterns: ['x'],
  })
  assert.equal(cleaned.certainty, undefined)
  assert.equal(cleaned.graphEdge, undefined)
  assert.equal(cleaned.people[0].name, 'Priya')

  const priya = allCases().find((c) => c.id === 'h-useful-priya')
  const { merged, inject, ops, rejected } = runArmMerge(
    priya,
    { people: [{ name: 'Priya', role: 'coworker', qualifier: null }] },
    'C',
  )
  const scored = scoreCell(priya, 'C', { raw: { people: [{ name: 'Priya', role: 'coworker' }] }, merged, inject, ops, rejected })
  assert.equal(scored.pass, true, JSON.stringify(scored.findings))
})

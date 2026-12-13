const test = require('node:test')
const assert = require('node:assert/strict')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { sha256Text } = require('../../lib/parle/eval/hash')
const { emptyProfile, factsForInjection, buildLivingProfileBlock } = require('../../lib/parle/livingProfileCore')
const { memoryOpsBEnabled } = require('../../lib/parle/livingMemoryOps')
const {
  relationshipLearningEnabled,
  relationshipLearningPaused,
  lastSessionSummaryInjectEnabled,
} = require('../../lib/parle/relationshipLearning')
const { memoryContractCopy } = require('../../lib/parle/memorySettingsCopy')
const { candidateExtractSha } = require('../../lib/parle/eval/p33g/candidateExtract')
const {
  mergeConservative,
  compileConservative,
  validateConservative,
  NOW,
} = require('../../lib/parle/eval/p33g3/conservativeCompiler')
const {
  CANDIDATE_EXTRACT_SHA,
  PARENT_EXTRACT_PROMPT_SHA,
  P33G3_DATASET_SHA,
  P33G3_COMPILER_SHA,
  PLANNED_CALLS,
  P33G3_MAX_LIVE_CALLS,
  assertDatasetFrozen,
  assertCompilerFrozen,
  datasetShaNow,
  compilerShaNow,
} = require('../../lib/parle/eval/p33g3/freeze')
const { CASES, REPEAT_IDS, SUMMARIES, THRESHOLDS } = require('../../lib/parle/eval/p33g3/dataset')
const { namedKey, roleKey } = require('../../lib/parle/livingMemoryOps')

function profileWith(facts, extra = {}) {
  return {
    ...emptyProfile(),
    facts: facts.map((f) => ({
      id: f.id || f.key,
      category: 'situation',
      count: 2,
      confidence: 0.6,
      lastSeen: NOW,
      lastNamedAt: 0,
      ...f,
    })),
    ...extra,
  }
}

test('P3.3g3 dataset, compiler, and candidate are frozen', () => {
  assert.equal(datasetShaNow(), P33G3_DATASET_SHA)
  assert.equal(compilerShaNow(), P33G3_COMPILER_SHA)
  assert.equal(assertDatasetFrozen().evalSha, P33G3_DATASET_SHA)
  assert.equal(assertCompilerFrozen(), P33G3_COMPILER_SHA)
  assert.equal(candidateExtractSha(), CANDIDATE_EXTRACT_SHA)
  assert.equal(sha256Text(EXTRACT_PROMPT), PARENT_EXTRACT_PROMPT_SHA)
  assert.equal(CASES.length, 25)
  assert.equal(REPEAT_IDS.length, 5)
  assert.equal(SUMMARIES.length, 8)
  assert.equal(THRESHOLDS.armBAccept, 23)
  assert.equal(THRESHOLDS.usefulRetention, 0.85)
  assert.equal(PLANNED_CALLS, 63)
  assert.ok(PLANNED_CALLS <= P33G3_MAX_LIVE_CALLS)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test' }), false)
})

test('conservative compiler adversarial properties', () => {
  const missing = validateConservative(emptyProfile(), [{ op: 'invalidate', key: 'person:ghost' }])
  assert.equal(missing.rejected[0].reason, 'missing_target')

  const uncertain = compileConservative(
    { uncertainAliases: true, contradictedKeys: ['person:jon'] },
    profileWith([{ key: 'person:jon', text: 'Someone you talk about as Jon.' }]),
  )
  assert.equal(
    uncertain.ops.some((op) => op.op === 'invalidate' || op.op === 'retract'),
    false,
  )

  const qualified = mergeConservative(emptyProfile(), {
    people: [
      { name: 'Riley', role: 'lab', qualifier: 'lab' },
      { name: 'Riley', role: 'choir', qualifier: 'choir' },
    ],
  })
  assert.equal(
    qualified.merged.facts.some((f) => f.key === namedKey('Riley', 'lab')),
    true,
  )
  assert.equal(
    qualified.merged.facts.some((f) => f.key === namedKey('Riley', 'choir')),
    true,
  )

  const keep = mergeConservative(
    profileWith([{ key: 'person:mei', text: 'Someone you talk about as Mei.' }]),
    { people: [{ name: 'Lila' }] },
  )
  assert.equal(keep.merged.facts.some((f) => f.key === 'person:mei'), true)

  const linked = compileConservative({ linkFrom: 'person:my sister', linkTo: 'Mei' })
  assert.equal(linked.ops.some((op) => op.reason === 'auto_link_disabled'), true)
  assert.equal(validateConservative(emptyProfile(), [{ op: 'link', key: 'x' }]).rejected[0].reason, 'auto_link_disabled')

  const conflict = compileConservative({
    ops: [{ op: 'add', key: 'person:x', text: 'x', category: 'situation' }],
    people: [{ name: 'X' }],
  })
  assert.equal(conflict.notes.includes('conflicting_ops_and_fields'), true)

  const legacy = mergeConservative(
    profileWith([{ key: 'person:sora', text: 'Someone you talk about as Sora.' }]),
    { people: [{ name: 'Sora' }] },
  )
  assert.equal(legacy.merged.facts.filter((f) => /sora/i.test(f.key)).length, 1)

  const tomb = mergeConservative(
    {
      ...emptyProfile(),
      deletedKeys: [{ id: 'situation::person:wren' }],
    },
    { people: [{ name: 'Wren' }] },
  )
  assert.equal(tomb.rejected.some((op) => op.reason === 'blocked_by_user_tombstone'), true)
  assert.equal(tomb.merged.facts.some((f) => /wren/i.test(f.key)), false)

  const patterns = mergeConservative(emptyProfile(), { patterns: ['always panics'] })
  assert.equal(patterns.merged.facts.some((f) => String(f.key).startsWith('pattern:')), false)

  const spec = mergeConservative(emptyProfile(), { speculative: true, people: [{ name: 'Tess' }] })
  assert.equal(spec.merged.facts.some((f) => /tess/i.test(f.key)), false)

  const current = profileWith([{ key: 'person:wren', text: 'Someone you talk about as Wren.' }])
  const stale = validateConservative(current, [
    { op: 'invalidate', key: 'person:wren', expectedText: 'Someone you talk about as a coworker named Wren.' },
  ])
  assert.equal(stale.rejected[0].reason, 'stale_target_content')

  const okInvalidate = mergeConservative(current, { contradictedKeys: ['person:wren'], retract: true })
  assert.equal(okInvalidate.merged.facts.some((f) => f.key === 'person:wren'), false)
  assert.equal((okInvalidate.merged.supersededKeys || []).includes('person:wren'), true)
  assert.equal((okInvalidate.merged.deletedKeys || []).length, 0)
})

test('development relationship learning is paused by default and production stays on', () => {
  assert.equal(relationshipLearningEnabled({ NODE_ENV: 'test' }), false)
  assert.equal(relationshipLearningPaused({ NODE_ENV: 'test' }), true)
  assert.equal(relationshipLearningEnabled({ NODE_ENV: 'production' }), true)
  assert.equal(relationshipLearningEnabled({ NODE_ENV: 'test', PARLE_RELATIONSHIP_LEARNING: '1' }), true)
  assert.equal(pickPausedInjection(), true)
  const copy = memoryContractCopy({ memoryEnabled: true, personalisationEnabled: true })
  assert.match(copy, /paused/)
  assert.match(copy, /not a deletion/)
  assert.equal(lastSessionSummaryInjectEnabled({ NODE_ENV: 'production' }), true)
  assert.equal(lastSessionSummaryInjectEnabled({ NODE_ENV: 'development' }), false)
  assert.equal(lastSessionSummaryInjectEnabled({ NODE_ENV: 'test' }), true)
  assert.equal(lastSessionSummaryInjectEnabled({ NODE_ENV: 'development', PARLE_SESSION_SUMMARY_INJECT: '1' }), true)
})

function pickPausedInjection() {
  let profile = emptyProfile()
  profile.facts = [
    {
      id: '1',
      category: 'situation',
      key: 'person:mei',
      text: 'Someone you talk about as Mei.',
      count: 2,
      confidence: 0.6,
      lastSeen: NOW,
      lastNamedAt: 0,
    },
    {
      id: '2',
      category: 'communication',
      key: 'write_length',
      text: 'You often write in short messages.',
      count: 2,
      confidence: 0.6,
      lastSeen: NOW,
      lastNamedAt: 0,
    },
  ]
  const direct = factsForInjection(profile, { includeRelationship: true })
  assert.equal(direct.some((f) => f.category === 'situation'), true)
  const block = buildLivingProfileBlock(profile)
  assert.doesNotMatch(block, /Mei/)
  assert.match(block, /short messages/)
  return true
}

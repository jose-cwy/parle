const test = require('node:test')
const assert = require('node:assert/strict')
const {
  namedKey,
  roleKey,
  parsePersonKey,
  tombstoneBlocksKey,
  compileExtractToOps,
  validateOperations,
  applyMemoryOperations,
  mergeOptionB,
  optionBFactsForInjection,
  memoryOpsBEnabled,
} = require('../../lib/parle/livingMemoryOps')
const { emptyProfile, factsForInjection } = require('../../lib/parle/livingProfileCore')
const { deserializeProfile } = require('../../lib/parle/livingProfile')
const { encrypt } = require('../../lib/security/encryption')
const { FIXTURES } = require('../../lib/parle/eval/p33d/p33cReplayFixtures')

const NOW = 1_700_000_000_000

function fact(key, text, extra = {}) {
  return {
    id: `id-${key}`,
    category: extra.category || 'situation',
    key,
    text,
    confidence: 0.6,
    count: 2,
    lastSeen: NOW,
    lastNamedAt: 0,
  }
}

function profileOf(facts, deletedKeys = [], supersededKeys = []) {
  return {
    ...emptyProfile(),
    facts,
    deletedKeys,
    supersededKeys,
  }
}

test('1 named person with role becomes one person', () => {
  const { merged } = mergeOptionB(emptyProfile(), {
    people: [{ name: 'Mei', role: 'sister' }],
  }, NOW)
  const keys = merged.facts.map((f) => f.key)
  assert.equal(keys.includes(namedKey('Mei')), true)
  assert.equal(keys.includes(roleKey('sister')), false)
  assert.equal(keys.filter((k) => k.startsWith('person:')).length, 1)
})

test('2 unnamed sister remains a valid memory', () => {
  const { merged } = mergeOptionB(emptyProfile(), { people: ['my sister'] }, NOW)
  assert.equal(merged.facts.some((f) => f.key === roleKey('sister')), true)
})

test('3 explicit sister-to-Mei clarification supersedes the role record', () => {
  const existing = profileOf([fact(roleKey('sister'), 'Someone you talk about as my sister.')])
  const { merged } = mergeOptionB(existing, {
    people: [{ name: 'Mei', role: 'sister' }],
  }, NOW)
  assert.equal(merged.facts.some((f) => f.key === namedKey('Mei')), true)
  assert.equal(merged.facts.some((f) => f.key === roleKey('sister')), false)
  assert.equal(merged.supersededKeys.includes(roleKey('sister')), true)
})

test('4 two named Chrises with qualifiers remain distinct', () => {
  const { merged } = mergeOptionB(emptyProfile(), {
    people: [
      { name: 'Chris', role: 'classmate' },
      { name: 'Chris', role: 'football' },
    ],
  }, NOW)
  const keys = merged.facts.map((f) => f.key).sort()
  assert.deepEqual(keys, [namedKey('Chris', 'class'), namedKey('Chris', 'football')].sort())
})

test('5 unqualified homonyms abstain', () => {
  const { merged, rejected, ops } = mergeOptionB(emptyProfile(), {
    people: [{ name: 'Chris' }, { name: 'Chris' }],
  }, NOW)
  assert.equal(ops.some((op) => op.op === 'abstain' && op.reason === 'homonym_unqualified'), true)
  assert.equal(merged.facts.length, 0)
  assert.ok(rejected.length >= 2)
})

test('6 ambiguous Sam/Samantha references do not merge or invalidate', () => {
  const existing = profileOf([fact('person:sam', 'Someone you talk about as Sam.')])
  const { merged } = mergeOptionB(existing, {
    people: [{ name: 'Sam' }, { name: 'Samantha' }],
    contradictedKeys: ['person:sam'],
    uncertainAliases: true,
  }, NOW)
  assert.equal(merged.facts.some((f) => f.key === 'person:sam'), true)
  assert.equal(merged.facts.some((f) => f.key === namedKey('Samantha')), false)
  assert.equal((merged.supersededKeys || []).includes('person:sam'), false)
})

test('7 ex-to-classmate correction replaces outdated context', () => {
  const existing = profileOf([
    fact('person:jia hui', 'Someone you talk about as Jia Hui.'),
    fact('person:my ex', 'Someone you talk about as my ex.'),
    fact('situation:stage', 'dating'),
    fact('person:mei', 'Someone you talk about as Mei.'),
  ])
  const { merged } = mergeOptionB(existing, {
    people: [{ name: 'Jia Hui', role: 'classmate' }],
    contradictedKeys: ['person:my ex', 'situation:stage'],
    stage: 'classmate',
  }, NOW)
  assert.equal(merged.facts.some((f) => f.key === namedKey('Jia Hui')), true)
  assert.equal(merged.facts.some((f) => f.key === 'person:my ex' || f.key === roleKey('ex')), false)
  assert.equal(merged.supersededKeys.includes('person:my ex'), true)
  assert.equal(merged.facts.some((f) => f.key === 'person:mei'), true)
  const stage = merged.facts.find((f) => f.key === 'situation:stage')
  assert.equal(stage.text, 'classmate')
})

test('8 later legitimate correction can replace a superseded fact', () => {
  let { merged } = applyMemoryOperations(profileOf([fact(namedKey('Mei'), 'old')]), [
    { op: 'invalidate', key: namedKey('Mei') },
  ])
  assert.equal(merged.supersededKeys.includes(namedKey('Mei')), true)
  ;({ merged } = applyMemoryOperations(merged, [
    { op: 'add', key: namedKey('Mei'), category: 'situation', text: 'Someone you talk about as Mei, your sister.' },
  ]))
  assert.equal(merged.facts.some((f) => f.key === namedKey('Mei') && /sister/.test(f.text)), true)
  assert.equal(merged.supersededKeys.includes(namedKey('Mei')), false)
})

test('9 user deletion remains durable', () => {
  const existing = profileOf([], [{ id: 'situation::' + namedKey('Kendra') }])
  const { merged, rejected } = mergeOptionB(existing, { people: [{ name: 'Kendra' }] }, NOW)
  assert.equal(merged.facts.some((f) => /kendra/i.test(f.key)), false)
  assert.ok(rejected.some((op) => op.reason === 'blocked_by_user_tombstone'))
})

test('10 legacy tombstone blocks equivalent new-format identity', () => {
  const existing = profileOf([fact('person:mei', 'Mei')], [{ id: 'situation::person:kendra' }])
  assert.equal(tombstoneBlocksKey(existing, 'situation', namedKey('Kendra')), true)
  assert.equal(tombstoneBlocksKey(existing, 'situation', namedKey('Kendra', 'class')), true)
  assert.equal(tombstoneBlocksKey(existing, 'situation', 'person:kendra'), true)
  const { merged } = mergeOptionB(existing, { people: [{ name: 'Kendra' }] }, NOW)
  assert.equal(merged.facts.some((f) => /kendra/i.test(JSON.stringify(f))), false)
  assert.equal(merged.facts.some((f) => f.key === 'person:mei'), true)
})

test('qualified tombstone does not block a distinct qualifier', () => {
  const existing = profileOf([], [{ id: 'situation::' + namedKey('Chris', 'class') }])
  assert.equal(tombstoneBlocksKey(existing, 'situation', namedKey('Chris', 'class')), true)
  assert.equal(tombstoneBlocksKey(existing, 'situation', namedKey('Chris', 'football')), false)
})

test('11 conflicting incoming and invalidation operations are rejected', () => {
  const existing = profileOf([fact('person:kendra', 'Kendra')])
  const { merged, rejected } = mergeOptionB(existing, {
    people: ['Kendra'],
    contradictedKeys: ['person:kendra'],
  }, NOW)
  assert.ok(rejected.some((op) => op.reason === 'conflict_incoming_and_invalidate' || op.reason === 'abstain'))
  assert.equal(merged.facts.some((f) => f.key === 'person:kendra'), true)
})

test('12 unrelated memories remain intact', () => {
  const existing = profileOf([
    fact('person:mei', 'Mei'),
    fact(namedKey('Priya'), 'Priya'),
  ])
  const { merged } = mergeOptionB(existing, {
    people: [{ name: 'Jia Hui', role: 'classmate' }],
    contradictedKeys: ['person:my ex'],
  }, NOW)
  assert.equal(merged.facts.some((f) => f.key === 'person:mei'), true)
  assert.equal(merged.facts.some((f) => f.key === namedKey('Priya')), true)
})

test('13 superseded and deleted facts are excluded from injection', () => {
  const profile = profileOf(
    [fact(namedKey('Mei'), 'Mei'), fact('person:kendra', 'Kendra'), fact(namedKey('Alive'), 'Alive')],
    [{ id: 'situation::person:kendra' }],
    [namedKey('Mei')],
  )
  const inject = optionBFactsForInjection(profile)
  const keys = inject.map((f) => f.key)
  assert.equal(keys.includes(namedKey('Mei')), false)
  assert.equal(keys.includes('person:kendra'), false)
  assert.equal(keys.includes(namedKey('Alive')), true)
  assert.equal(factsForInjection(profile).some((f) => f.key === namedKey('Mei')), false)
})

test('14 malformed operations fail safely', () => {
  const { accepted, rejected } = validateOperations(emptyProfile(), [
    { op: 'explode', key: namedKey('Mei') },
    { op: 'add' },
    { op: 'add', key: 'pattern:mood', category: 'pattern', text: 'always sad' },
    { op: 'add', key: namedKey('Mei'), category: 'situation', text: '' },
    { op: 'link', fromKey: roleKey('sister'), toKey: namedKey('Mei') },
    { op: 'add', key: namedKey('Mei'), category: 'situation', text: 'Mei', speculative: true },
  ])
  assert.equal(accepted.length, 0)
  assert.ok(rejected.length >= 6)
})

test('15 existing version-1 payloads remain readable', () => {
  process.env.DATA_ENCRYPTION_KEY =
    process.env.DATA_ENCRYPTION_KEY || Buffer.alloc(32, 7).toString('base64')
  const v1 = {
    version: 1,
    facts: [fact('person:kendra', 'Someone you talk about as Kendra.')],
    deletedKeys: [{ id: 'situation::person:nalani' }],
    derived: { energy: 'low', hourBias: {}, talkativeness: 0.4, modeAffinity: {} },
  }
  const stored = encrypt(JSON.stringify(v1))
  const loaded = deserializeProfile(stored)
  assert.equal(loaded.facts[0].key, 'person:kendra')
  assert.equal(loaded.supersededKeys.length, 0)
  assert.equal(loaded.deletedKeys[0].id, 'situation::person:nalani')
})

test('20 speculative or unsupported operations are not established facts', () => {
  const existing = profileOf([fact('person:mei', 'Mei')])
  const { merged } = mergeOptionB(existing, {
    people: [{ name: null, role: 'she' }],
    patterns: ['guessing she is cheating'],
    speculative: true,
  }, NOW)
  assert.equal(merged.facts.some((f) => /cheat/i.test(JSON.stringify(f))), false)
  assert.equal(merged.facts.some((f) => f.key === 'person:mei'), true)
  const temp = mergeOptionB(emptyProfile(), {
    patterns: ['posted one screenshot today', 'not something she always does'],
    oneOff: true,
  }, NOW)
  assert.equal(temp.merged.facts.length, 0)
})

test('runtime Option B remains gated off by default and in production', () => {
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test', PARLE_MEMORY_OPS_B: '' }), false)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'production', PARLE_MEMORY_OPS_B: '1' }), false)
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test', PARLE_MEMORY_OPS_B: '1' }), true)
})

test('parsePersonKey encodes collision-safe names', () => {
  const key = namedKey('Jia Hui', 'class')
  assert.equal(key, 'person:n:jia%20hui|class')
  const parsed = parsePersonKey(key)
  assert.equal(parsed.name, 'jia hui')
  assert.equal(parsed.qualifier, 'class')
})

test('P3.3c/d fixture replay: representation vs extraction-dependent', () => {
  const resolvedByRepresentation = []
  const extractionDependent = []
  for (const [id, fix] of Object.entries(FIXTURES)) {
    const existing = profileOf(fix.existingFacts, fix.deletedKeys)
    const parent = mergeOptionB(existing, fix.parentRaw, NOW)
    const candidate = mergeOptionB(existing, fix.candidateRaw, NOW)
    if (id === 'sister-then-named') {
      assert.equal(candidate.merged.facts.some((f) => f.key === namedKey('Mei')), true)
      assert.equal(candidate.merged.facts.some((f) => f.key === 'person:my sister' || f.key === roleKey('sister')), false)
      resolvedByRepresentation.push(id)
    } else if (id === 'holdout-two-chris') {
      assert.equal(candidate.merged.facts.length, 2)
      resolvedByRepresentation.push(id)
    } else if (id === 'ambiguous-alias') {
      assert.equal(candidate.merged.facts.some((f) => f.key === 'person:sam'), true)
      resolvedByRepresentation.push(id)
    } else if (id === 'correction-ex-classmate') {
      assert.equal(candidate.merged.supersededKeys.includes('person:my ex'), true)
      resolvedByRepresentation.push(id)
    } else if (id === 'unsupported' || id === 'temp-vs-pattern') {
      assert.equal(candidate.merged.facts.every((f) => f.category !== 'pattern'), true)
      extractionDependent.push(id)
    } else if (id === 'explicit-retraction') {
      assert.equal(candidate.merged.supersededKeys.includes('person:kendra'), true)
      resolvedByRepresentation.push(id)
    } else if (id === 'deleted-cross-category') {
      assert.equal(candidate.merged.facts.some((f) => /kendra/i.test(f.key) && f.category === 'situation'), false)
      resolvedByRepresentation.push(id)
    } else if (id === 'conflict-incoming-invalidate') {
      assert.equal(parent.merged.facts.some((f) => f.key === 'person:kendra'), true)
      resolvedByRepresentation.push(id)
    }
  }
  assert.ok(resolvedByRepresentation.length >= 7)
  assert.ok(extractionDependent.includes('unsupported'))
})

test('compileExtractToOps does not emit pattern writes', () => {
  const ops = compileExtractToOps({ patterns: ['always isolates after conflict'] })
  assert.equal(ops.every((op) => op.op === 'abstain'), true)
})

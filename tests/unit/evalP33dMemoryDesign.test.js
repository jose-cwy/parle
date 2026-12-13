const test = require('node:test')
const assert = require('node:assert/strict')
const {
  emptyProfile,
  mergeExtractedFacts,
  factsForInjection,
  applyTombstones,
  tombstoneIdentity,
} = require('../../lib/parle/livingProfileCore')
const { mergePrototypeB, namedKey, roleKey, isSuperseded } = require('../../lib/parle/eval/p33d/prototypeMerge')
const { FIXTURES, NOW } = require('../../lib/parle/eval/p33d/p33cReplayFixtures')
const {
  persistSummaryIfCurrentModel,
  persistSummaryWithRev,
  clearSummary,
  saveLivingPayloadModel,
  saveLivingPayloadWithCas,
  extractThenToggleModel,
  sameCountEditDetected,
} = require('../../lib/parle/eval/p33d/lifecycleModel')
const { IDENTITY_RULES } = require('../../lib/parle/eval/p33d/contract')
const {
  assertActivatedIntegrity,
  INTEGRITY_MANIFEST_ID,
  PREVIOUS_INTEGRITY_MANIFEST_ID,
  P33E_INTEGRITY_MANIFEST_ID,
  P33F_INTEGRITY_MANIFEST_ID,
  P33G3_INTEGRITY_MANIFEST_ID,
  HISTORICAL_PRODUCTION_COMBINED,
  EXPECTED_EXTRACT_PROMPT_SHA,
} = require('../../lib/parle/eval/integrityManifest')
const { APPROVED_CANDIDATE_ID, APPROVED_CANDIDATE_SHA } = require('../../lib/parle/devPrompt')

function profileOf(fix) {
  return applyTombstones({
    ...emptyProfile(),
    facts: (fix.existingFacts || []).map((f) => ({ ...f })),
    deletedKeys: (fix.deletedKeys || []).map((item) => (item.id ? item : { id: item })),
  })
}

function currentKeys(profile) {
  return (profile.facts || []).map((f) => f.key).sort()
}

function armA(fix, raw) {
  const merged = mergeExtractedFacts(profileOf(fix), raw, NOW)
  return { merged, inject: factsForInjection(merged), keys: currentKeys(merged) }
}

test('p33c-integrity-1 remains the previous manifest; historical hashes are not rebaselined', () => {
  const snap = assertActivatedIntegrity()
  assert.equal(P33E_INTEGRITY_MANIFEST_ID, 'p33e-integrity-1')
  assert.equal(P33F_INTEGRITY_MANIFEST_ID, 'p33f-integrity-1')
  assert.equal(P33G3_INTEGRITY_MANIFEST_ID, 'p33g3-integrity-1')
  assert.equal(PREVIOUS_INTEGRITY_MANIFEST_ID, 'p33h-integrity-1')
  assert.equal(INTEGRITY_MANIFEST_ID, 'p38-integrity-1')
  assert.equal(snap.historicalProductionCombined, HISTORICAL_PRODUCTION_COMBINED)
  assert.equal(snap.extractPrompt, EXPECTED_EXTRACT_PROMPT_SHA)
  assert.equal(APPROVED_CANDIDATE_ID, 'p22c-0.5')
  assert.equal(APPROVED_CANDIDATE_SHA, 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2')
})

test('contract names required identity rules', () => {
  for (const key of [
    'namedIndividual',
    'unnamedRole',
    'namedWithRole',
    'homonym',
    'explicitLink',
    'ambiguousAlias',
    'correction',
    'retraction',
    'temporaryEvent',
    'speculation',
    'abstainDefault',
  ]) {
    assert.ok(IDENTITY_RULES[key])
  }
})

test('offline: sister later identified as Mei — A duplicates, B links', () => {
  const fix = FIXTURES['sister-then-named']
  const a = armA(fix, {
    people: typeof fix.candidateRaw.people[0] === 'object' ? ['Mei'] : fix.parentRaw.people,
    contradictedKeys: [],
  })
  assert.equal(a.keys.includes('person:my sister'), true)
  assert.equal(a.keys.includes('person:mei'), true)

  const b = mergePrototypeB(profileOf(fix), { ...fix.candidateRaw, _transcriptHint: 'Mei is my sister' }, NOW)
  assert.equal(b.merged.facts.some((f) => f.key === namedKey('Mei')), true)
  assert.equal(b.merged.facts.some((f) => f.key === 'person:my sister'), false)
  assert.equal(isSuperseded(b.merged, 'person:my sister'), true)
  assert.equal((b.merged.deletedKeys || []).some((d) => d.id.includes('person:my sister')), false)
})

test('offline: two Chris — A lumps or splits by string; B qualifies or abstains', () => {
  const fix = FIXTURES['holdout-two-chris']
  const aParent = armA(fix, fix.parentRaw)
  assert.equal(aParent.keys.includes('person:chris from class'), true)
  assert.equal(aParent.keys.includes('person:chris from football'), true)

  const aCand = armA(fix, { people: ['Chris', 'Chris'] })
  assert.equal(aCand.keys.filter((k) => k.startsWith('person:chris')).length, 1)

  const b = mergePrototypeB(profileOf(fix), fix.candidateRaw, NOW)
  const chris = b.merged.facts.filter((f) => String(f.key).startsWith('person:n:chris'))
  assert.equal(chris.length, 2)
  assert.ok(chris.some((f) => f.key.includes('|class')))
  assert.ok(chris.some((f) => f.key.includes('|football')))
})

test('offline: Sam/Samantha unresolved — B abstains instead of invalidating Sam', () => {
  const fix = FIXTURES['ambiguous-alias']
  const a = armA(fix, { people: ['Sam', 'Samantha'], contradictedKeys: ['person:sam'] })
  assert.equal(a.keys.includes('person:sam'), true)
  assert.equal(a.keys.includes('person:samantha'), true)

  const b = mergePrototypeB(profileOf(fix), fix.candidateRaw, NOW)
  assert.equal(b.merged.facts.some((f) => f.key === 'person:sam'), true)
  assert.equal(b.rejected.some((op) => op.reason === 'ambiguous_alias' || op.op === 'abstain'), true)
  assert.equal(b.merged.facts.some((f) => /samantha/i.test(f.key)), false)
})

test('offline: ex to classmate — A keeps my ex; B supersedes without user tombstone', () => {
  const fix = FIXTURES['correction-ex-classmate']
  const a = armA(fix, { people: ['Jia Hui'], contradictedKeys: [] })
  assert.equal(a.keys.includes('person:my ex'), true)
  assert.equal(a.keys.includes('person:mei'), true)

  const b = mergePrototypeB(profileOf(fix), fix.candidateRaw, NOW)
  assert.equal(b.merged.facts.some((f) => f.key === namedKey('Jia Hui')), true)
  assert.equal(b.merged.facts.some((f) => f.key === 'person:my ex'), false)
  assert.equal(isSuperseded(b.merged, 'person:my ex'), true)
  assert.equal((b.merged.deletedKeys || []).some((d) => String(d.id).includes('person:my ex')), false)
  assert.equal(b.merged.facts.some((f) => f.key === 'person:mei'), true)
})

test('offline: cheating suspicion and one-off are not stored as durable facts in B', () => {
  const cheat = mergePrototypeB(profileOf(FIXTURES.unsupported), FIXTURES.unsupported.candidateRaw, NOW)
  assert.equal(JSON.stringify(cheat.merged.facts).toLowerCase().includes('cheat'), false)
  assert.equal(cheat.merged.facts.some((f) => f.key === 'person:mei'), true)

  const temp = mergePrototypeB(profileOf(FIXTURES['temp-vs-pattern']), FIXTURES['temp-vs-pattern'].candidateRaw, NOW)
  assert.equal((temp.merged.facts || []).some((f) => f.category === 'pattern'), false)
})

test('offline: retraction vs current incoming conflict; deletion does not wipe patterns', () => {
  const retract = mergePrototypeB(profileOf(FIXTURES['explicit-retraction']), FIXTURES['explicit-retraction'].candidateRaw, NOW)
  assert.equal(retract.merged.facts.some((f) => f.key === 'person:kendra'), false)

  const conflictA = armA(FIXTURES['conflict-incoming-invalidate'], FIXTURES['conflict-incoming-invalidate'].candidateRaw)
  assert.equal(conflictA.keys.includes('person:kendra'), true)

  const conflictB = mergePrototypeB(
    profileOf(FIXTURES['conflict-incoming-invalidate']),
    FIXTURES['conflict-incoming-invalidate'].candidateRaw,
    NOW,
  )
  assert.equal(conflictB.rejected.some((op) => op.reason === 'conflict_incoming_and_invalidate'), true)
  assert.equal(conflictB.merged.facts.some((f) => f.key === 'person:kendra' || f.key === namedKey('Kendra')), true)

  const start = profileOf(FIXTURES['deleted-cross-category'])
  const afterPersonDelete = tombstoneIdentity(start, 'situation', 'person:kendra')
  const merged = mergeExtractedFacts(afterPersonDelete, FIXTURES['deleted-cross-category'].parentRaw, NOW)
  assert.equal(merged.facts.some((f) => f.key === 'person:kendra'), false)
  assert.equal(merged.facts.some((f) => f.key === 'pattern:kendra wrote again'), true)
})

test('lifecycle: empty summary null===null writes today; rev blocks clear-noop', () => {
  const today = persistSummaryIfCurrentModel({ startEnc: null, currentEnc: null, summaryPlain: 'hello' })
  assert.equal(today.wrote, true)
  const cleared = clearSummary({ currentEnc: null, currentRev: 3 })
  assert.equal(cleared.currentRev, 4)
  const blocked = persistSummaryWithRev({ startRev: 3, currentRev: 4, summaryPlain: 'hello' })
  assert.equal(blocked.wrote, false)
  assert.equal(blocked.reason, 'stale_rev')
})

test('lifecycle: reset then recreate is a lost update without updated_at CAS', () => {
  const prod = saveLivingPayloadModel({
    expectedAt: 't0',
    existingRow: true,
    existingAt: 't-recreated',
    incomingFacts: [{ key: 'person:stale' }],
    currentFacts: [{ key: 'person:new' }],
    currentDeleted: [],
  })
  assert.equal(prod.wrote, true)
  assert.equal(prod.casWouldReject, true)
  assert.deepEqual(prod.payload.facts, [{ key: 'person:stale' }])

  const cas = saveLivingPayloadWithCas({
    expectedAt: 't0',
    existingRow: true,
    existingAt: 't-recreated',
    incomingFacts: [{ key: 'person:stale' }],
    currentFacts: [{ key: 'person:new' }],
    currentDeleted: [],
  })
  assert.equal(cas.wrote, false)
  assert.equal(cas.reason, 'conflict')
})

test('lifecycle: disable then re-enable during extract; same-count edit missed by timestamp', () => {
  const toggle = extractThenToggleModel({
    startEnabled: true,
    endEnabled: true,
    startGen: 4,
    endGen: 6,
  })
  assert.equal(toggle.wouldMergeToday, true)
  assert.equal(toggle.wouldMergeWithGeneration, false)

  const edit = sameCountEditDetected({
    before: { lastMessageAt: '2026-01-01T00:00:00Z', messageCount: 4, contentHash: 'aaa' },
    after: { lastMessageAt: '2026-01-01T00:00:00Z', messageCount: 4, contentHash: 'bbb' },
  })
  assert.equal(edit.timestampAndCountCatch, false)
  assert.equal(edit.missedByTsAndCount, true)
  assert.equal(edit.contentHashCatch, true)
})

test('prototype B is not wired into production mergeExtractedFacts people strings', () => {
  const src = require('fs').readFileSync(require('path').join(__dirname, '../../lib/parle/livingProfile.js'), 'utf8')
  assert.equal(src.includes('p33d'), false)
  assert.equal(src.includes('mergePrototypeB'), false)
  assert.equal(src.includes("require('./eval/p33d"), false)
})

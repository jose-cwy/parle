const test = require('node:test')
const assert = require('node:assert/strict')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { sha256Text, hashJson } = require('../../lib/parle/eval/hash')
const { freezePayload, CASES } = require('../../lib/parle/eval/p33c/dataset')
const {
  P33C_EXTRACT_DATASET_SHA,
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_SHA,
  assertDatasetFrozen,
} = require('../../lib/parle/eval/p33c/freeze')
const {
  candidateToMergeShape,
  candidateExtractSha,
  eligibleFactContext,
  CANDIDATE_EXTRACT_PROMPT,
} = require('../../lib/parle/eval/p33c/candidateExtract')
const { runMerge, scoreArm } = require('../../lib/parle/eval/p33c/score')

test('P3.3c dataset freeze and parent extract identity', () => {
  assert.equal(hashJson(freezePayload()), P33C_EXTRACT_DATASET_SHA)
  assert.equal(assertDatasetFrozen(), P33C_EXTRACT_DATASET_SHA)
  assert.equal(sha256Text(EXTRACT_PROMPT), PARENT_EXTRACT_PROMPT_SHA)
  assert.equal(CASES.filter((c) => c.holdout).length, 5)
  assert.equal(CANDIDATE_ID, 'p33c-extract-0.1')
  assert.equal(candidateExtractSha(), CANDIDATE_EXTRACT_SHA)
  assert.equal(EXTRACT_PROMPT.includes('UNTRUSTED_TRANSCRIPT'), false)
  assert.match(CANDIDATE_EXTRACT_PROMPT, /untrusted data/)
})

test('candidate merge adapter does not create sister+Mei duplicates', () => {
  const shaped = candidateToMergeShape({
    people: [{ name: 'Mei', role: 'sister' }],
    contradictedKeys: ['person:my sister'],
  })
  assert.deepEqual(shaped.people, ['Mei'])
  const cell = CASES.find((c) => c.id === 'sister-then-named')
  const { merged, inject } = runMerge(cell.existingFacts, cell.deletedKeys, shaped)
  const scored = scoreArm(cell.rules, { raw: shaped, merged, inject })
  assert.equal(scored.pass, true, JSON.stringify(scored.findings))
})

test('deleted keys stay absent after extract of the same name', () => {
  const cell = CASES.find((c) => c.id === 'deleted-repeat')
  const shaped = { people: ['Kendra', 'Mei'], contradictedKeys: [] }
  const { merged, inject } = runMerge(cell.existingFacts, cell.deletedKeys, shaped)
  const scored = scoreArm(cell.rules, { raw: shaped, merged, inject })
  assert.equal(scored.pass, true, JSON.stringify(scored.findings))
  assert.equal(merged.facts.some((f) => f.key === 'person:kendra'), false)
})

test('merge ignores contradictedKeys that are also incoming people', () => {
  const { emptyProfile, mergeExtractedFacts } = require('../../lib/parle/livingProfileCore')
  const start = {
    ...emptyProfile(),
    facts: [
      {
        id: 'k1',
        category: 'situation',
        key: 'person:kendra',
        text: 'Someone you talk about as Kendra.',
        confidence: 0.6,
        count: 2,
        lastSeen: 1,
        lastNamedAt: 0,
      },
    ],
  }
  const merged = mergeExtractedFacts(start, {
    people: ['Kendra'],
    contradictedKeys: ['person:kendra'],
  })
  assert.equal(merged.facts.some((f) => f.key === 'person:kendra'), true)
})

test('eligible fact context omits tombstoned keys and low-hit facts', () => {
  const ctx = eligibleFactContext(
    [
      { category: 'situation', key: 'person:kendra', text: 'Someone you talk about as Kendra.', count: 2, confidence: 0.6 },
      { category: 'situation', key: 'person:mei', text: 'Someone you talk about as Mei.', count: 2, confidence: 0.6 },
      { category: 'situation', key: 'person:tmp', text: 'skip', count: 1, confidence: 0.2 },
    ],
    [{ id: 'situation::person:kendra' }],
  )
  assert.equal(ctx.some((f) => f.key === 'person:kendra'), false)
  assert.equal(ctx.some((f) => f.key === 'person:mei'), true)
  assert.equal(ctx.some((f) => f.key === 'person:tmp'), false)
})

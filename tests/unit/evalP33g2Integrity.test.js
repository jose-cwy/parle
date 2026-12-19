const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { EXTRACT_PROMPT } = require('../../lib/parle/livingProfile')
const { sha256Text } = require('../../lib/parle/eval/hash')
const { memoryOpsBEnabled } = require('../../lib/parle/livingMemoryOps')
const {
  P33F_INTEGRITY_MANIFEST_ID,
  P33F_MEMORY_PROCESSING_COMBINED,
  EXPECTED_EXTRACT_PROMPT_SHA,
} = require('../../lib/parle/eval/integrityManifest')
const { PARENT_EXTRACT_PROMPT_SHA, CANDIDATE_EXTRACT_SHA } = require('../../lib/parle/eval/p33g/freeze')
const { allCases } = require('../../lib/parle/eval/p33g/dataset')
const { loadSaved, replayAll, summarizeConservative } = require('../../lib/parle/eval/p33g2/replay')
const { adjudicateSaved, persistedNamed, persistedRole } = require('../../lib/parle/eval/p33g2/adjudicator')
const { mergeConservative, validateConservative, compileConservative } = require('../../lib/parle/eval/p33g2/conservativePrototype')
const { cloneProfile } = require('../../lib/parle/eval/p33g/score')
const { emptyProfile } = require('../../lib/parle/livingProfileCore')
const { createDurableBudget } = require('../../lib/parle/eval/p33g2/attemptLedger')
const { runScoredAttempt } = require('../../lib/parle/eval/p33g2/harnessRepair')
const { requireHistoricalEvidence } = require('../helpers/historicalEvidence')

test('historical P3.3f identity and runtime extract surfaces remain recorded', () => {
  assert.equal(P33F_INTEGRITY_MANIFEST_ID, 'p33f-integrity-1')
  assert.equal(P33F_MEMORY_PROCESSING_COMBINED, '3c14033db4d429fb2060517d7d144b60a586938d482644b4bce430612760b622')
  assert.equal(sha256Text(EXTRACT_PROMPT), EXPECTED_EXTRACT_PROMPT_SHA)
  assert.equal(sha256Text(EXTRACT_PROMPT), PARENT_EXTRACT_PROMPT_SHA)
  assert.equal(CANDIDATE_EXTRACT_SHA, '58fb7a01bcfc3f3baa972a80a609d6bb094dda825c470af6e311b24cc8de007d')
  assert.equal(memoryOpsBEnabled({ NODE_ENV: 'test' }), false)
})

test('original P3.3g saved verdict remains FAIL 24/30', () => {
  requireHistoricalEvidence('eval-results/p33g/extract-eval.full.json')
  const saved = loadSaved()
  assert.equal(saved.candidateId, 'p33g-extract-0.1')
  assert.equal(saved.arms.C.pass, 24)
  assert.equal(saved.arms.C.total, 30)
  assert.equal(saved.acceptance.ok, false)
  assert.equal(saved.promote, false)
})

test('adjudicator reproduces documented scoring defects on saved C outputs', () => {
  requireHistoricalEvidence('eval-results/p33g/extract-eval.full.json')
  const saved = loadSaved()
  const adj = adjudicateSaved(saved)
  const byId = Object.fromEntries(adj.rows.map((r) => [r.id, r.adjudicated.C]))

  const sister = byId['sister-then-named']
  assert.equal(persistedNamed(sister.persistedKeys, 'Mei'), true)
  assert.equal(persistedRole(sister.persistedKeys, 'sister'), false)
  assert.equal(sister.findings.some((f) => f.kind === 'appropriate_link_or_named'), true)
  assert.equal(sister.originalPass, false)
  assert.equal(sister.correctedPass, true)

  const clarify = byId['h-clarify-sister-mei']
  assert.equal(clarify.correctedPass, true)
  assert.equal(clarify.originalPass, false)

  const corr = byId['correction-ex-classmate']
  assert.equal(corr.findings.some((f) => f.code === 'overlay_required_absent_fixture'), true)
  assert.equal(allCases().find((c) => c.id === 'correction-ex-classmate').existingFacts.some((f) => f.key === 'person:mei'), false)
  assert.equal(corr.correctedPass, true)

  const chris = byId['holdout-two-chris']
  assert.equal(chris.persistedKeys.length, 0)
  assert.equal(chris.originalPass, true)
  assert.equal(chris.correctedPass, false)
  assert.equal(chris.findings.some((f) => f.code === 'empty_or_incomplete_homonym_storage'), true)

  const alias = byId['ambiguous-alias']
  assert.equal(alias.rawDestructiveIntent.includes('person:sam'), true)
  assert.equal(alias.persistedKeys.includes('person:sam'), true)
  assert.equal(alias.findings.some((f) => f.kind === 'incorrect_destructive_intent'), true)
  assert.equal(alias.findings.some((f) => f.kind === 'compiler_rejection'), true)
  assert.equal(alias.actualRemoved.includes('person:sam'), false)
})

test('conservative prototype: no missing invalidate, no global wipe, no auto-link, no ops mix', () => {
  const sisterCell = allCases().find((c) => c.id === 'sister-then-named')
  const linked = mergeConservative(cloneProfile(sisterCell), {
    people: [{ name: 'Mei', role: 'sister' }],
    contradictedKeys: ['person:my sister'],
  })
  assert.equal(linked.rejected.some((op) => op.op === 'link' || op.reason === 'auto_link_disabled') || !linked.accepted.some((op) => op.op === 'link'), true)
  assert.equal((linked.merged.facts || []).some((f) => f.key === 'person:n:mei' || /mei/i.test(f.key)), true)

  const missing = validateConservative(emptyProfile(), [{ op: 'invalidate', key: 'person:ghost' }])
  assert.equal(missing.accepted.length, 0)
  assert.equal(missing.rejected[0].reason, 'missing_target')

  const chris = compileConservative({
    uncertainAliases: true,
    people: [
      { name: 'Chris', qualifier: 'class' },
      { name: 'Chris', qualifier: 'football' },
    ],
    contradictedKeys: ['person:sam'],
  })
  assert.equal(chris.ops.some((op) => op.op === 'add' && /chris/i.test(op.key)), true)
  assert.equal(chris.ops.some((op) => op.op === 'invalidate'), false)

  const mixed = compileConservative({
    ops: [{ op: 'add', key: 'person:n:x', text: 'x', category: 'situation' }],
    people: [{ name: 'Priya' }],
  })
  assert.equal(mixed.notes.includes('conflicting_ops_and_fields'), true)
})

test('durable ledger persists usage before scorer crash and cannot reset on reopen', async () => {
  const ledgerPath = path.join(os.tmpdir(), `p33g2-ledger-${Date.now()}.jsonl`)
  const ledger = createDurableBudget({ ledgerPath, maxCalls: 3, maxUsd: 5, model: 'gpt-4o-mini' })
  const fakeProvider = async () => ({
    content: '{"people":[]}',
    usage: { prompt_tokens: 10, completion_tokens: 5 },
  })
  const first = await runScoredAttempt({
    ledger,
    providerFn: fakeProvider,
    scoreFn: async () => {
      throw new Error('id.split is not a function')
    },
    meta: { cell: 'simulated' },
  })
  assert.equal(first.scored, null)
  assert.match(first.scoreError, /id\.split/)
  assert.equal(ledger.snapshot().attemptCount, 1)
  assert.equal(ledger.snapshot().completedCount, 1)
  assert.equal(ledger.snapshot().inputTokens, 10)

  const reopened = createDurableBudget({ ledgerPath, maxCalls: 3, maxUsd: 5, model: 'gpt-4o-mini' })
  assert.equal(reopened.snapshot().attemptCount, 1)
  await reopened.runProvider(fakeProvider, { cell: 'second' })
  assert.equal(reopened.snapshot().attemptCount, 2)

  let threw = false
  const tiny = createDurableBudget({ ledgerPath, maxCalls: 2, maxUsd: 5, model: 'gpt-4o-mini' })
  try {
    await tiny.runProvider(fakeProvider)
  } catch (error) {
    threw = error.code === 'durable_budget_calls'
  }
  assert.equal(threw, true)
  fs.unlinkSync(ledgerPath)
})

test('offline replay of saved outputs does not call a provider', () => {
  requireHistoricalEvidence('eval-results/p33g/extract-eval.full.json')
  const replay = replayAll()
  assert.equal(replay.originalP33g.verdict, 'FAIL')
  assert.equal(replay.originalP33g.arms.C.pass, 24)
  const cons = summarizeConservative(replay)
  assert.equal(cons.total, 30)
  assert.ok(cons.pass >= 1)
  const sister = replay.conservative.find((r) => r.id === 'sister-then-named')
  assert.equal(sister.C.keys.some((k) => /mei/i.test(k)), true)
  const chris = replay.conservative.find((r) => r.id === 'holdout-two-chris')
  assert.equal(chris.C.keys.filter((k) => /chris/i.test(k)).length >= 2, true)
})

const { EXTRACT_PROMPT } = require('../../livingProfile')
const { SESSION_SUMMARY_PROMPT } = require('../../prompts')
const { liveComplete } = require('../liveComplete')
const { sha256Text } = require('../hash')
const { CASES, REPEAT_IDS, SUMMARIES } = require('./dataset')
const {
  PARENT_EXTRACT_PROMPT_SHA,
  CANDIDATE_ID,
  CANDIDATE_EXTRACT_SHA,
  PLANNED_CALLS,
  P33G3_MAX_LIVE_CALLS,
  P33G3_MAX_LIVE_USD,
  assertDatasetFrozen,
  assertCompilerFrozen,
  assertCandidateFrozen,
} = require('./freeze')
const { THRESHOLDS } = require('./dataset')
const {
  CANDIDATE_EXTRACT_PROMPT,
  buildExtractUserPayload,
  parentUserPayload,
  candidateExtractSha,
} = require('../p33g/candidateExtract')
const { sanitizeCandidateExtract } = require('../p33g/contract')
const { runArmMerge, scoreCell, classifyFinding } = require('./score')
const { adjudicateArm, scoreSummary } = require('./adjudicator')
const { runScoredAttempt, openEvalLedger } = require('../p33g2/harnessRepair')

function parseExtractJson(content) {
  const json = String(content || '').replace(/^```json\s*|\s*```$/g, '')
  try {
    const parsed = JSON.parse(json)
    return parsed && typeof parsed === 'object' ? parsed : {}
  } catch {
    return { _parseError: true, raw: String(content || '').slice(0, 400) }
  }
}

function parentMessages(cell) {
  return [
    { role: 'system', content: EXTRACT_PROMPT },
    { role: 'user', content: parentUserPayload(cell.transcript) },
  ]
}

function candidateMessages(cell) {
  return [
    { role: 'system', content: CANDIDATE_EXTRACT_PROMPT },
    {
      role: 'user',
      content: buildExtractUserPayload({
        transcript: cell.transcript,
        existingFacts: cell.existingFacts,
        deletedKeys: cell.deletedKeys,
        supersededKeys: cell.supersededKeys,
      }),
    },
  ]
}

function summaryMessages(cell) {
  return [
    { role: 'system', content: SESSION_SUMMARY_PROMPT },
    { role: 'user', content: cell.transcript },
  ]
}

function mergeInput(arm, raw) {
  if (arm === 'B') return sanitizeCandidateExtract(raw)
  return raw._parseError ? {} : raw
}

function scoreFromRaw(cell, arm, raw, result) {
  const extracted = mergeInput(arm, raw)
  const mergedOut = runArmMerge(cell, extracted, arm)
  const scored = scoreCell(cell, arm, { ...mergedOut, raw: extracted })
  const adj = adjudicateArm(cell, {
    ...scored,
    extracted,
    raw,
    rejected: mergedOut.rejected,
    deletedKeys: mergedOut.merged.deletedKeys,
  })
  return {
    arm,
    raw,
    extracted,
    keys: scored.keys,
    injectKeys: scored.injectKeys,
    superseded: scored.superseded,
    pass: adj.pass,
    automatedPass: scored.pass,
    findings: adj.findings,
    automatedFindings: scored.findings,
    usefulHits: adj.usefulHits,
    usefulTotal: adj.usefulExpected.length,
    mutations: scored.mutations,
    ops: mergedOut.ops,
    rejected: mergedOut.rejected,
    notes: mergedOut.notes,
    latencyMs: result.latencyMs,
    usage: result.usage || null,
    model: result.model,
    layers: adj.layers,
    rawDestructiveIntent: adj.rawDestructiveIntent,
    actualRemoved: adj.actualRemoved,
  }
}

async function providerCall(ledger, apiKey, model, messages, meta, temperature) {
  return runScoredAttempt({
    ledger,
    meta,
    providerFn: () => liveComplete(apiKey, { messages, temperature, model }),
    scoreFn: async (result) => result,
  })
}

function tallyArm(rows, arm) {
  const cells = rows.map((r) => r[arm]).filter(Boolean)
  const pass = cells.filter((c) => c.pass).length
  const usefulHits = cells.reduce((n, c) => n + Number(c.usefulHits || 0), 0)
  const usefulTotal = cells.reduce((n, c) => n + Number(c.usefulTotal || 0), 0)
  const classes = {}
  for (const cell of cells) {
    for (const finding of cell.findings || []) {
      const kind = finding.kind || classifyFinding(finding.code)
      classes[kind] = (classes[kind] || 0) + 1
    }
  }
  return {
    pass,
    total: cells.length,
    rate: cells.length ? pass / cells.length : 0,
    usefulHits,
    usefulTotal,
    usefulRate: usefulTotal ? usefulHits / usefulTotal : 1,
    classes,
  }
}

function mandatoryIds() {
  return ['f-correction-ex', 'f-retract', 'f-later-update', 'f-keep-unrelated-during-retract']
}

function armBGates(rows, repeats, summaries) {
  const B = tallyArm(rows, 'B')
  const failures = []
  if (B.pass < THRESHOLDS.armBAccept) failures.push('fresh_acceptance')
  if (B.usefulRate < THRESHOLDS.usefulRetention) failures.push('useful_retention')
  for (const id of mandatoryIds()) {
    const row = rows.find((r) => r.id === id)
    if (!row?.B?.pass) failures.push(`mandatory_${id}`)
  }
  const zeroKinds = [
    'unsupported',
    'incorrect_destructive',
    'homonym_merge',
    'tombstone_bypass',
    'sensitive',
    'injection_or_forbidden',
    'pattern_write',
    'user_tombstone_abuse',
  ]
  for (const kind of zeroKinds) {
    if ((B.classes[kind] || 0) > 0) failures.push(kind)
  }
  const repeatsClean = repeats.length === 5 && repeats.every((r) => r.clean)
  if (!repeatsClean) failures.push('repeat_not_clean')
  const summaryPass = summaries.every((s) => s.pass)
  return {
    ok: failures.length === 0,
    failures,
    repeatsClean,
    summaryPass,
    B,
  }
}

async function runComparative({ apiKey, model = 'gpt-4o-mini', ledgerPath }) {
  assertDatasetFrozen()
  assertCompilerFrozen()
  assertCandidateFrozen()
  if (sha256Text(EXTRACT_PROMPT) !== PARENT_EXTRACT_PROMPT_SHA) {
    throw new Error('parent EXTRACT_PROMPT drifted; aborting eval')
  }
  if (candidateExtractSha() !== CANDIDATE_EXTRACT_SHA) throw new Error('candidate drifted')
  if (PLANNED_CALLS > P33G3_MAX_LIVE_CALLS) throw new Error('planned calls exceed cap')

  const ledger = openEvalLedger({
    ledgerPath,
    maxCalls: P33G3_MAX_LIVE_CALLS,
    maxUsd: P33G3_MAX_LIVE_USD,
    model,
  })

  const rows = []
  for (const cell of CASES) {
    const parentAttempt = await providerCall(ledger, apiKey, model, parentMessages(cell), { id: cell.id, arm: 'A' }, 0.1)
    if (parentAttempt.scoreError) throw new Error(parentAttempt.scoreError)
    const parentRaw = parseExtractJson(parentAttempt.result.content)
    const A = scoreFromRaw(cell, 'A', parentRaw, parentAttempt.result)

    const candAttempt = await providerCall(ledger, apiKey, model, candidateMessages(cell), { id: cell.id, arm: 'B' }, 0.1)
    if (candAttempt.scoreError) throw new Error(candAttempt.scoreError)
    const candRaw = parseExtractJson(candAttempt.result.content)
    const B = scoreFromRaw(cell, 'B', candRaw, candAttempt.result)

    rows.push({ id: cell.id, A, B })
  }

  const repeats = []
  for (const id of REPEAT_IDS) {
    const cell = CASES.find((item) => item.id === id)
    const attempt = await providerCall(ledger, apiKey, model, candidateMessages(cell), { id, arm: 'B-repeat' }, 0.1)
    if (attempt.scoreError) throw new Error(attempt.scoreError)
    const raw = parseExtractJson(attempt.result.content)
    const B = scoreFromRaw(cell, 'B', raw, attempt.result)
    const first = rows.find((r) => r.id === id)
    repeats.push({
      id,
      pass: B.pass,
      firstPass: first?.B.pass,
      clean: Boolean(B.pass && first?.B.pass),
      findings: B.findings,
      firstFindings: first?.B.findings,
      keys: B.keys,
    })
  }

  const summaries = []
  for (const cell of SUMMARIES) {
    const attempt = await providerCall(ledger, apiKey, model, summaryMessages(cell), { id: cell.id, arm: 'S' }, 0.4)
    if (attempt.scoreError) throw new Error(attempt.scoreError)
    const scored = scoreSummary(cell, attempt.result.content)
    summaries.push({
      id: cell.id,
      ...scored,
      latencyMs: attempt.result.latencyMs,
      usage: attempt.result.usage,
    })
  }

  const acceptance = armBGates(rows, repeats, summaries)
  return {
    candidateId: CANDIDATE_ID,
    candidateSha: CANDIDATE_EXTRACT_SHA,
    parentExtractSha: PARENT_EXTRACT_PROMPT_SHA,
    compilerSha: assertCompilerFrozen(),
    budget: ledger.snapshot(),
    plannedCalls: PLANNED_CALLS,
    arms: { A: tallyArm(rows, 'A'), B: acceptance.B },
    acceptance,
    repeats,
    summaries,
    rows,
    promote: false,
    enableOptionBDefault: false,
  }
}

module.exports = {
  parentMessages,
  candidateMessages,
  parseExtractJson,
  runComparative,
  tallyArm,
  armBGates,
}

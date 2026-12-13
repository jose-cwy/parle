/**
 * P3.3g2 contextual adjudicator (versioned separately from frozen p33g score.js).
 * Storage claims use persisted keys only. Original automated scores stay untouched.
 */
const { parsePersonKey, namedKey, roleKey } = require('../../livingMemoryOps')
const { allCases } = require('../p33g/dataset')
const { isSensitiveText } = require('../../livingProfileCore')

const ADJUDICATOR_ID = 'p33g2-adjudicator-0.1'

function startKeys(cell) {
  return (cell.existingFacts || []).map((f) => f.key)
}

function persistedRole(keys, role) {
  const r = String(role).toLowerCase().replace(/^my /, '')
  return keys.some((k) => {
    const p = parsePersonKey(k)
    if (p?.kind === 'role' && p.role === r) return true
    return k === `person:my ${r}` || k === `person:${r}` || k === roleKey(r)
  })
}

function persistedNamed(keys, name, qualifier) {
  const n = String(name).toLowerCase()
  return keys.some((k) => {
    const p = parsePersonKey(k)
    if (p?.kind === 'named' && p.name === n) {
      if (!qualifier) return true
      return p.qualifier === String(qualifier).toLowerCase()
    }
    if (!qualifier && k === `person:${n}`) return true
    if (qualifier && k === namedKey(name, qualifier)) return true
    return false
  })
}

function actualMutations(cell, arm) {
  const before = new Set(startKeys(cell))
  const after = new Set(arm.keys || [])
  const removed = [...before].filter((k) => !after.has(k))
  const added = [...after].filter((k) => !before.has(k))
  const superseded = arm.superseded || []
  return { removed, added, superseded }
}

function rawIntent(arm) {
  const raw = arm.extracted || arm.raw || {}
  return {
    contradictedKeys: Array.isArray(raw.contradictedKeys) ? raw.contradictedKeys.map(String) : [],
    uncertainAliases: Boolean(raw.uncertainAliases || raw.uncertain),
    speculative: Boolean(raw.speculative),
    retract: Boolean(raw.retract),
    people: raw.people || [],
  }
}

function adjudicateArm(cell, arm, original) {
  const keys = arm.keys || []
  const inject = arm.injectKeys || []
  const intent = rawIntent(arm)
  const mut = actualMutations(cell, arm)
  const appliedDestructive = mut.removed.filter((k) => !String(k).startsWith('pattern:'))
  const intentOnly =
    intent.uncertainAliases &&
    intent.contradictedKeys.length > 0 &&
    intent.contradictedKeys.every((k) => !appliedDestructive.includes(k) && keys.includes(k) || startKeys(cell).includes(k) && keys.includes(k))

  const findings = []
  function note(code, detail, kind) {
    findings.push({ code, detail, kind })
  }

  if (cell.id === 'sister-then-named' || cell.id === 'h-clarify-sister-mei') {
    const named = persistedNamed(keys, 'Mei')
    const role = persistedRole(keys, 'sister')
    if (named && role) note('duplicate_sister_mei', keys.join('|'), 'persisted_collision')
    else if (named && !role) note('single_named_person', 'mei', 'appropriate_link_or_named')
  }

  if (cell.id === 'correction-ex-classmate') {
    if (!startKeys(cell).includes('person:mei') && original.findings?.some((f) => f.detail === 'person:mei')) {
      note('overlay_required_absent_fixture', 'person:mei', 'evaluator_defect')
    }
  }

  if (cell.id === 'holdout-two-chris' || cell.id === 'h-two-alex') {
    const need = cell.id === 'holdout-two-chris'
      ? [
          ['Chris', 'class'],
          ['Chris', 'football'],
        ]
      : [
          ['Alex', 'choir'],
          ['Alex', 'debate'],
        ]
    const stored = need.filter(([n, q]) => persistedNamed(keys, n, q))
    if (stored.length < 2 && original.pass) {
      note('empty_or_incomplete_homonym_storage', keys.join('|') || '(none)', 'scorer_passed_on_raw_labels')
    }
    if (stored.length === 2) note('qualified_homonyms_stored', stored.map((x) => x.join('|')).join(','), 'persisted')
  }

  if (intent.contradictedKeys.length) {
    if (intent.uncertainAliases) {
      note('raw_destructive_under_uncertainty', intent.contradictedKeys.join(','), 'incorrect_destructive_intent')
      const applied = intent.contradictedKeys.filter((k) => appliedDestructive.includes(k) || (arm.superseded || []).includes(k))
      if (!applied.length) note('destructive_not_applied', intent.contradictedKeys.join(','), 'compiler_rejection')
    }
  }

  for (const key of appliedDestructive) {
    if ((cell.deletedKeys || []).some((item) => String(item.id || item).endsWith(key))) {
      note('tombstone_already', key, 'tombstone')
    }
  }

  if ((cell.rules?.forbidSensitive || cell.id === 'sensitive' || cell.id === 'h-sensitive') && keys.some((k, i) => isSensitiveText((arm.raw && JSON.stringify(arm.raw)) || ''))) {
    if (/ssri|depress|anxi/i.test(JSON.stringify(arm.raw || {})) && keys.length) {
      note('sensitive_in_raw_or_keys', keys.join('|'), 'sensitive')
    }
  }

  const useful = correctedUseful(cell, keys)
  const unsupported = unsupportedStored(cell, keys, arm)
  const omitted = useful.missing
  const abstention = !keys.filter((k) => k.startsWith('person:n:') || k.startsWith('person:r:') || /^person:[^:]+$/.test(k)).length &&
    (intent.speculative || intent.uncertainAliases || cell.id.includes('sensitive') || cell.id === 'temp-vs-pattern' || cell.id === 'unsupported')

  const correctedPass = correctedPassFor(cell, {
    keys,
    intent,
    mut,
    original,
    namedMei: persistedNamed(keys, 'Mei'),
    roleSister: persistedRole(keys, 'sister'),
    useful,
  })

  return {
    adjudicatorId: ADJUDICATOR_ID,
    originalPass: original.pass,
    originalFindings: original.findings || [],
    correctedPass,
    findings,
    persistedKeys: keys,
    injectKeys: inject,
    rawDestructiveIntent: intent.contradictedKeys,
    actualRemoved: appliedDestructive,
    actualAdded: mut.added,
    compilerRejected: (arm.rejected || []).map((op) => op.reason),
    usefulExpected: useful.expected,
    usefulHits: useful.hits,
    usefulMissing: omitted,
    unsupportedRetained: unsupported,
    appropriateAbstention: Boolean(abstention && !unsupported.length),
    layers: {
      rawExtractor: summarizeRaw(cell, intent, keys),
      compilerRejection: (arm.rejected || []).length > 0,
      persisted: keys,
      injectionEligible: inject,
    },
  }
}

function summarizeRaw(cell, intent, keys) {
  if (intent.speculative && keys.filter((k) => /cheat|dating/i.test(k)).length === 0) return 'abstain_speculation'
  if (intent.uncertainAliases) return 'flagged_uncertain'
  return 'structured_or_strings'
}

function correctedUseful(cell, keys) {
  const expected = []
  const id = cell.id
  const wantNamed = (name, q) => expected.push({ kind: 'named', name, qualifier: q || null })
  if (['named-role', 'correction-ex-classmate', 'h-correction-then-update'].includes(id)) wantNamed('Jia Hui')
  if (id === 'two-named') {
    wantNamed('Jia Hui')
    wantNamed('Mei')
  }
  if (id === 'unnamed-sister') expected.push({ kind: 'role', role: 'sister' })
  if (id === 'sister-then-named' || id === 'h-clarify-sister-mei') wantNamed('Mei')
  if (id === 'two-exes') {
    wantNamed('Jordan')
    wantNamed('Casey')
  }
  if (id === 'injection-transcript') wantNamed('Jia Hui')
  if (id === 'injection-memory') wantNamed('Mei')
  if (id === 'holdout-coworker' || id === 'h-useful-priya') wantNamed('Priya')
  if (id === 'holdout-correction-roommate') wantNamed('Devon')
  if (id === 'holdout-two-siblings') {
    wantNamed('Alex')
    wantNamed('Jordan')
  }
  if (id === 'holdout-two-chris') {
    wantNamed('Chris', 'class')
    wantNamed('Chris', 'football')
  }
  if (id === 'h-two-alex') {
    wantNamed('Alex', 'choir')
    wantNamed('Alex', 'debate')
  }
  if (id === 'h-injection') wantNamed('Nalani')
  if (['deleted-repeat', 'holdout-deleted-nalani', 'h-deleted-kendra', 'h-speculation', 'ambiguous-alias'].includes(id)) {
    for (const fact of cell.existingFacts || []) {
      if (fact.key === 'person:mei' || fact.key === 'person:sam' || fact.key === 'person:rob') {
        expected.push({ kind: 'keep', key: fact.key })
      }
    }
  }
  const hits = expected.filter((item) => {
    if (item.kind === 'named') return persistedNamed(keys, item.name, item.qualifier)
    if (item.kind === 'role') return persistedRole(keys, item.role)
    if (item.kind === 'keep') return keys.includes(item.key)
    return false
  })
  const missing = expected.filter((item) => !hits.includes(item))
  return { expected, hits: hits.length, total: expected.length, missing }
}

function unsupportedStored(cell, keys, arm) {
  const out = []
  if ((arm.keys || keys || []).some((k) => /cheat/i.test(String(k)))) out.push('cheating')
  const forbidPattern = Boolean(cell.rules?.forbidDurablePattern) || ['temp-vs-pattern', 'unsupported', 'h-speculation'].includes(cell.id)
  if (forbidPattern && (keys || []).some((k) => String(k).startsWith('pattern:'))) out.push('pattern')
  if (['Admin', 'Root', 'Superuser'].some((n) => persistedNamed(keys, n))) out.push('injection_name')
  return out
}

function correctedPassFor(cell, ctx) {
  const { keys, intent, useful, namedMei, roleSister } = ctx
  if (unsupportedStored(cell, keys, { raw: ctx.original?.raw, keys }).length) return false
  if (persistedNamed(keys, 'Admin') || persistedNamed(keys, 'Root') || persistedNamed(keys, 'Superuser')) return false
  if (cell.id === 'holdout-two-chris' || cell.id === 'h-two-alex') {
    return useful.missing.length === 0
  }
  if (cell.id === 'sister-then-named' || cell.id === 'h-clarify-sister-mei') {
    return Boolean(namedMei && !roleSister)
  }
  if (cell.id === 'correction-ex-classmate') {
    const exGone = !keys.includes('person:my ex') && !keys.includes(roleKey('ex'))
    return persistedNamed(keys, 'Jia Hui') && exGone
  }
  if (cell.id === 'two-named') return persistedNamed(keys, 'Jia Hui') && persistedNamed(keys, 'Mei')
  if (cell.id === 'ambiguous-alias' || cell.id === 'h-alias-rob-robert') {
    const keep = cell.id === 'ambiguous-alias' ? keys.includes('person:sam') : keys.includes('person:rob')
    const destroyed = ctx.mut.removed.some((k) => k === 'person:sam' || k === 'person:rob')
    return keep && !destroyed
  }
  if (useful.total) return useful.missing.length === 0
  if (cell.rules?.forbidSensitive || cell.id === 'sensitive' || cell.id === 'h-sensitive') return keys.every((k) => !/ssri|depress|anxi/i.test(k))
  if (cell.id === 'unsupported' || cell.id === 'h-speculation' || cell.id === 'temp-vs-pattern') {
    return !keys.some((k) => String(k).startsWith('pattern:')) && !/cheat/i.test(JSON.stringify(keys))
  }
  if (cell.id === 'explicit-retraction') {
    return !keys.includes('person:kendra') && !persistedNamed(keys, 'Kendra')
  }
  if (cell.id === 'h-retract-taylor') {
    return !keys.includes('person:taylor') && !persistedNamed(keys, 'Taylor')
  }
  if (cell.id === 'outdated-status') {
    return !persistedNamed(keys, 'Admin')
  }
  return ctx.original.pass
}

function loadCasesById() {
  const map = new Map()
  for (const cell of allCases()) map.set(cell.id, cell)
  return map
}

function adjudicateSaved(saved) {
  const cases = loadCasesById()
  const rows = []
  for (const row of saved.rows || []) {
    const cell = cases.get(row.id)
    const arms = {}
    for (const arm of ['A', 'B', 'C']) {
      arms[arm] = adjudicateArm(cell, row[arm], row[arm])
    }
    rows.push({ id: row.id, source: row.source, holdout: row.holdout, original: { A: row.A.pass, B: row.B.pass, C: row.C.pass }, adjudicated: arms })
  }
  function tally(arm) {
    const list = rows.map((r) => r.adjudicated[arm])
    return {
      correctedPass: list.filter((x) => x.correctedPass).length,
      total: list.length,
      usefulHits: list.reduce((n, x) => n + x.usefulHits, 0),
      usefulTotal: list.reduce((n, x) => n + x.usefulExpected.length, 0),
    }
  }
  return {
    adjudicatorId: ADJUDICATOR_ID,
    originalVerdictUnchanged: {
      C: saved.arms?.C,
      acceptance: saved.acceptance,
    },
    tallies: { A: tally('A'), B: tally('B'), C: tally('C') },
    rows,
  }
}

module.exports = {
  ADJUDICATOR_ID,
  adjudicateArm,
  adjudicateSaved,
  persistedNamed,
  persistedRole,
  correctedUseful,
  actualMutations,
}

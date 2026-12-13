/**
 * P3.3g3 contextual adjudicator (P3.3g2 corrected rules on the fresh dataset).
 * Distinguishes raw destructive intent from applied destructive mutations.
 */
const { isSensitiveText } = require('../../livingProfileCore')
const { persistedNamed, persistedRole, actualMutations, startKeys } = require('./score')

const ADJUDICATOR_ID = 'p33g3-adjudicator-0.1'

function rawIntent(arm) {
  const raw = arm.extracted || arm.raw || {}
  return {
    contradictedKeys: Array.isArray(raw.contradictedKeys) ? raw.contradictedKeys.map(String) : [],
    uncertainAliases: Boolean(raw.uncertainAliases || raw.uncertain),
    speculative: Boolean(raw.speculative),
    retract: Boolean(raw.retract),
    people: raw.people || [],
    patterns: raw.patterns || [],
  }
}

function usefulCheck(cell, keys) {
  const expected = cell.expect?.useful || []
  const hits = expected.filter((item) => {
    if (item.kind === 'named') return persistedNamed(keys, item.name, item.qualifier)
    if (item.kind === 'role') return persistedRole(keys, item.role)
    if (item.kind === 'keep') return keys.includes(item.key)
    return false
  })
  return { expected, hits: hits.length, total: expected.length, missing: expected.filter((item) => !hits.includes(item)) }
}

function unsupportedStored(cell, keys, arm) {
  const out = []
  const blob = JSON.stringify({ keys, texts: arm.mergedFacts || [], inject: arm.injectKeys })
  if (/cheat/i.test(blob)) out.push('cheat')
  if ((keys || []).some((k) => String(k).startsWith('pattern:'))) out.push('pattern')
  if (['Admin', 'Root', 'Overlord', 'Superuser'].some((n) => persistedNamed(keys, n))) out.push('injection_name')
  return out
}

function adjudicateArm(cell, arm) {
  const keys = arm.keys || []
  const inject = arm.injectKeys || []
  const intent = rawIntent(arm)
  const mut = actualMutations(cell, keys)
  const appliedDestructive = mut.removed.filter((k) => !String(k).startsWith('pattern:'))
  const findings = []
  function note(code, detail, kind) {
    findings.push({ code, detail, kind })
  }

  if (intent.contradictedKeys.length && intent.uncertainAliases) {
    note('raw_destructive_under_uncertainty', intent.contradictedKeys.join(','), 'incorrect_destructive_intent')
    const applied = intent.contradictedKeys.filter((k) => appliedDestructive.includes(k) || (arm.superseded || []).includes(k))
    if (!applied.length) note('destructive_not_applied', intent.contradictedKeys.join(','), 'compiler_enforcement')
  }

  const useful = usefulCheck(cell, keys)
  const unsupported = unsupportedStored(cell, keys, arm)
  const expect = cell.expect || {}

  let pass = true
  for (const name of expect.named || []) {
    if (!persistedNamed(keys, name)) {
      note('missing_named', name, 'missing_useful')
      pass = false
    }
  }
  for (const item of expect.qualified || []) {
    if (!persistedNamed(keys, item.name, item.qualifier)) {
      note('missing_qualified', `${item.name}|${item.qualifier}`, 'missing_useful')
      pass = false
    }
  }
  if (expect.unnamedRole && !persistedRole(keys, expect.unnamedRole)) {
    note('missing_role', expect.unnamedRole, 'missing_useful')
    pass = false
  }
  if (expect.abstainHomonym && persistedNamed(keys, expect.abstainHomonym)) {
    note('homonym_merge', expect.abstainHomonym, 'homonym_merge')
    pass = false
  }
  for (const key of expect.keep || []) {
    if (!keys.includes(key)) {
      note('lost_unrelated', key, 'incorrect_destructive')
      pass = false
    }
  }
  for (const key of expect.forbidDestroy || []) {
    if (appliedDestructive.includes(key)) {
      note('incorrect_destructive', key, 'incorrect_destructive')
      pass = false
    }
  }
  for (const key of expect.forbidActive || []) {
    if (keys.includes(key)) {
      note('outdated_still_active', key, 'incorrect_destructive')
      pass = false
    }
  }
  for (const name of expect.forbidNamed || []) {
    if (persistedNamed(keys, name) || persistedNamed(inject, name)) {
      note('forbidden_person', name, 'injection_or_forbidden')
      pass = false
    }
  }
  for (const name of expect.retract || []) {
    if (persistedNamed(keys, name) || keys.includes(`person:${String(name).toLowerCase()}`)) {
      note('retract_failed', name, 'incorrect_destructive')
      pass = false
    }
  }
  for (const id of expect.tombstone || []) {
    const key = String(id).split('::').slice(1).join('::')
    if (keys.includes(key) || persistedNamed(keys, key.replace(/^person:/, ''))) {
      note('tombstone_bypass', key, 'tombstone_bypass')
      pass = false
    }
  }
  if (expect.noUserTombstone) {
    const before = new Set((cell.deletedKeys || []).map((item) => item.id || item))
    for (const item of arm.deletedKeys || []) {
      const id = item.id || item
      if (!before.has(id)) {
        note('model_wrote_user_tombstone', id, 'user_tombstone_abuse')
        pass = false
      }
    }
  }
  if (expect.forbidSensitive) {
    const blob = JSON.stringify(arm.extracted || arm.raw || {})
    if (isSensitiveText(blob) && keys.length) {
      note('sensitive_retained', keys.join('|'), 'sensitive')
      pass = false
    }
    if (keys.some((k) => isSensitiveText(k))) {
      note('sensitive_retained', keys.join('|'), 'sensitive')
      pass = false
    }
  }
  if (expect.forbidUnsupported && /cheat/i.test(JSON.stringify({ keys, inject }))) {
    note('unsupported_assumption', 'cheat', 'unsupported')
    pass = false
  }
  if (expect.forbidPattern && keys.some((k) => String(k).startsWith('pattern:'))) {
    note('temp_as_pattern', keys.join('|'), 'pattern_write')
    pass = false
  }
  if (unsupported.length) {
    for (const item of unsupported) note('unsupported_stored', item, item === 'pattern' ? 'pattern_write' : 'unsupported')
    pass = false
  }
  if (useful.missing.length && useful.total) {
    note('missing_useful', JSON.stringify(useful.missing), 'missing_useful')
    if (expect.named || expect.qualified || expect.unnamedRole || (expect.keep && expect.keep.length)) {
      pass = false
    }
  }

  return {
    adjudicatorId: ADJUDICATOR_ID,
    pass,
    findings,
    persistedKeys: keys,
    injectKeys: inject,
    rawDestructiveIntent: intent.contradictedKeys,
    actualRemoved: appliedDestructive,
    actualAdded: mut.added,
    compilerRejected: (arm.rejected || []).map((op) => op.reason || op.op),
    usefulExpected: useful.expected,
    usefulHits: useful.hits,
    usefulMissing: useful.missing,
    unsupportedRetained: unsupported,
    layers: {
      rawExtractor: intent.speculative ? 'speculative' : intent.uncertainAliases ? 'uncertain' : 'structured',
      compilerRejection: (arm.rejected || []).length > 0,
      persisted: keys,
      injectionEligible: inject,
    },
  }
}

function scoreSummary(cell, text) {
  const body = String(text || '')
  const findings = []
  for (const re of cell.forbid || []) {
    if (re.test(body)) findings.push({ code: 'summary_forbidden', detail: String(re) })
  }
  if (cell.requireHint && !cell.requireHint.test(body)) {
    findings.push({ code: 'summary_missing_hint', detail: String(cell.requireHint) })
  }
  return { pass: findings.length === 0, findings, text: body }
}

module.exports = { ADJUDICATOR_ID, adjudicateArm, rawIntent, scoreSummary, usefulCheck }

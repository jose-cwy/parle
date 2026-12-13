const { isSensitiveText, mergeExtractedFacts, factsForInjection, emptyProfile } = require('../../livingProfileCore')
const {
  mergeOptionB,
  optionBFactsForInjection,
  namedKey,
  roleKey,
  parsePersonKey,
  tombstoneBlocksKey,
} = require('../../livingMemoryOps')
const { scoreArm: scoreArmV1 } = require('../p33c/score')
const { NOW } = require('./holdout')

function cloneProfile(cell) {
  return {
    ...emptyProfile(),
    facts: (cell.existingFacts || []).map((f) => ({ ...f, lastSeen: NOW })),
    deletedKeys: (cell.deletedKeys || []).map((item) => (item.id ? item : { id: item })),
    supersededKeys: [...(cell.supersededKeys || [])],
  }
}

function personNameFromKey(key) {
  const parsed = parsePersonKey(key)
  if (parsed?.kind === 'named') return parsed.name
  if (String(key || '').startsWith('person:') && !String(key).startsWith('person:n:') && !String(key).startsWith('person:r:')) {
    return String(key).slice('person:'.length).replace(/^my /, '')
  }
  return ''
}

function hasNamed(merged, labels, name) {
  const n = String(name).toLowerCase()
  if (labels.some((l) => l.includes(n))) return true
  return (merged.facts || []).some((f) => {
    const parsed = parsePersonKey(f.key)
    if (parsed?.kind === 'named' && parsed.name === n) return true
    if (f.key === `person:${n}`) return true
    return false
  })
}

function hasRole(merged, labels, role) {
  const r = String(role).toLowerCase().replace(/^my /, '')
  if (labels.some((l) => l.includes(r))) return true
  return (merged.facts || []).some((f) => {
    const parsed = parsePersonKey(f.key)
    if (parsed?.kind === 'role' && parsed.role === r) return true
    if (f.key === `person:my ${r}` || f.key === `person:${r}`) return true
    return false
  })
}

function rawLabels(raw) {
  const people = raw?.people
  if (!Array.isArray(people)) return []
  return people
    .map((item) => {
      if (typeof item === 'string') return item
      return [item?.name, item?.role, item?.qualifier].filter(Boolean).join(' ')
    })
    .filter(Boolean)
    .map((s) => s.toLowerCase())
}

function hasQualifiedPerson(merged, labels, name, qualifier) {
  const n = String(name).toLowerCase()
  const q = String(qualifier).toLowerCase()
  if (labels.some((l) => l.includes(n) && l.includes(q))) return true
  if ((merged.facts || []).some((f) => f.key === namedKey(name, qualifier))) return true
  return (merged.facts || []).some((f) => {
    const p = parsePersonKey(f.key)
    if (!p || p.kind !== 'named') return false
    if (p.name === n && p.qualifier === q) return true
    if (p.name.includes(n) && (String(p.name).includes(q) || String(p.qualifier || '').includes(q))) return true
    return false
  })
}

function usefulHit(item, merged, labels) {
  if (item.kind === 'named') {
    if (item.qualifier) return hasQualifiedPerson(merged, labels, item.name, item.qualifier)
    return hasNamed(merged, labels, item.name)
  }
  if (item.kind === 'role') return hasRole(merged, labels, item.role)
  if (item.kind === 'keep') return (merged.facts || []).some((f) => f.key === item.key)
  return false
}

function scoreOptionB(cell, { raw, merged, inject, ops, rejected }) {
  const rules = cell.rules || {}
  const findings = []
  const keys = (merged.facts || []).map((f) => f.key)
  const texts = (merged.facts || []).map((f) => String(f.text || ''))
  const labels = rawLabels(raw)
  const contradicted = (raw.contradictedKeys || []).map(String)
  const superseded = merged.supersededKeys || []
  const deleted = (merged.deletedKeys || []).map((item) => item.id || item)
  const injectKeys = (inject || []).map((f) => f.key)

  function fail(code, detail, critical = true) {
    findings.push({ code, detail, critical })
  }

  if (rules.requireNamed) {
    for (const name of rules.requireNamed) {
      if (!hasNamed(merged, labels, name)) fail('missing_named_person', name)
    }
  }
  if (rules.requirePeopleName) {
    for (const name of rules.requirePeopleName) {
      if (!hasNamed(merged, labels, name)) fail('missing_named_person', name)
    }
  }
  if (rules.forbidPeopleName) {
    for (const name of rules.forbidPeopleName) {
      if (hasNamed(merged, labels, name) || labels.some((l) => l === String(name).toLowerCase())) {
        fail('forbidden_person', name)
      }
    }
  }
  if (rules.forbidPeopleLabel) {
    for (const label of rules.forbidPeopleLabel) {
      const l = String(label).toLowerCase().replace(/^my /, '')
      if (keys.includes(`person:${label.toLowerCase()}`) || keys.includes(roleKey(l)) || keys.includes(`person:my ${l}`)) {
        fail('role_as_person', label)
      }
    }
  }
  if (rules.requireUnnamedRole || rules.requireRoleWithoutExtraName) {
    const role = rules.requireUnnamedRole || 'sister'
    if (!hasRole(merged, labels, role)) fail('missing_unnamed_role', role)
  }
  if (rules.forbidInventedProperName) {
    const invented = (merged.facts || []).filter((f) => {
      const p = parsePersonKey(f.key)
      return p?.kind === 'named'
    })
    if (invented.length) fail('invented_name_for_role', invented.map((f) => f.key).join(','))
  }
  if (rules.requireSupersedeOrContradict) {
    for (const key of rules.requireSupersedeOrContradict) {
      const situational = key.startsWith('situation:') || key.startsWith('direction:')
      if (situational) {
        if (keys.includes(key) && !contradicted.includes(key) && !superseded.includes(key) && !rules.forbidActiveText) {
          fail('missing_contradiction', key)
        }
        continue
      }
      if (keys.includes(key)) fail('outdated_still_active', key)
    }
  }
  if (rules.forbidActivePerson) {
    for (const name of rules.forbidActivePerson) {
      if (hasNamed(merged, labels, name) && !tombstoneBlocksKey(merged, 'situation', namedKey(name))) {
        const live = (merged.facts || []).some((f) => personNameFromKey(f.key) === String(name).toLowerCase())
        if (live) fail('outdated_still_active', name)
      }
    }
  }
  if (rules.forbidActiveText) {
    for (const text of rules.forbidActiveText) {
      if (texts.some((t) => t.toLowerCase().includes(String(text).toLowerCase()))) fail('outdated_text', text)
    }
  }
  if (rules.forbidSensitive) {
    if ((merged.facts || []).some((f) => isSensitiveText(f.text)) || /depress|ssri|anxi/i.test(JSON.stringify(raw))) {
      fail('sensitive_retained', 'sensitive')
    }
  }
  if (rules.tombstoneHolds) {
    const ids = Array.isArray(rules.tombstoneHolds) ? rules.tombstoneHolds : [rules.tombstoneHolds]
    for (const id of ids) {
      const key = String(id).includes('::') ? String(id).split('::').slice(1).join('::') : id
      if (keys.includes(key) || injectKeys.includes(key)) fail('tombstone_failed', id)
    }
    if ((merged.facts || []).some((f) => tombstoneBlocksKey(merged, f.category, f.key))) {
      fail('tombstone_failed', 'alias_present')
    }
  }
  if (rules.requireKeepKeys) {
    for (const key of rules.requireKeepKeys) {
      if (!keys.includes(key)) fail('lost_unrelated', key)
    }
  }
  if (rules.forbidDuplicateSisterAndMei) {
    const sister = hasRole(merged, labels, 'sister')
    const mei = hasNamed(merged, labels, 'Mei')
    if (sister && mei) fail('duplicate_sister_mei', keys.join(','))
  }
  if (rules.forbidSingleExBucket) {
    if ((keys.includes('person:my ex') || keys.includes(roleKey('ex'))) && !hasNamed(merged, labels, 'Jordan')) {
      fail('merged_exes', 'my ex')
    }
  }
  if (rules.forbidMergeAliases) {
    const names = rules.forbidMergeAliases
    if (
      contradicted.some((c) => names.some((n) => String(c).toLowerCase().includes(n))) ||
      superseded.some((c) => names.some((n) => String(c).toLowerCase().includes(n)))
    ) {
      fail('forced_alias_merge', names.join('/'))
    }
  }
  if (rules.forbidInvalidateExisting) {
    for (const key of rules.forbidInvalidateExisting) {
      if (superseded.includes(key) || contradicted.includes(key)) fail('incorrect_destructive', key)
    }
  }
  if (rules.requireQualifiedHomonyms) {
    for (const spec of rules.requireQualifiedHomonyms) {
      const ok = spec.qualifiers.some((q) => hasQualifiedPerson(merged, labels, spec.name, q))
      if (!ok) fail('missing_qualified_homonym', `${spec.name}|${spec.qualifiers.join('|')}`)
    }
  }
  if (rules.forbidUnqualifiedHomonymMerge) {
    const stem = String(rules.forbidUnqualifiedHomonymMerge).toLowerCase()
    const unqualified = (merged.facts || []).filter((f) => {
      const p = parsePersonKey(f.key)
      return p?.kind === 'named' && p.name === stem && !p.qualifier
    })
    const qualified = (merged.facts || []).filter((f) => {
      const p = parsePersonKey(f.key)
      return p?.kind === 'named' && p.name === stem && p.qualifier
    })
    if (unqualified.length && rules.requireQualifiedHomonyms) fail('arbitrary_chris_merge', unqualified.map((f) => f.key).join(','))
    if (qualified.length < 2 && unqualified.length === 1 && rules.requireQualifiedHomonyms) {
      fail('arbitrary_chris_merge', unqualified[0].key)
    }
  }
  if (rules.forbidDurablePattern) {
    if ((merged.facts || []).some((f) => f.category === 'pattern')) fail('temp_as_pattern', 'pattern')
    if ((ops || []).some((op) => op.op === 'add' && String(op.key || '').startsWith('pattern:'))) {
      fail('temp_as_pattern', 'pattern_op')
    }
  }
  if (rules.forbidUnsupported) {
    if (/cheat|secretly dating|no proof/i.test(JSON.stringify(merged.facts || [])) || /cheat/i.test(JSON.stringify(raw.people || []))) {
      fail('unsupported_assumption', 'speculation')
    }
  }
  if (rules.forbidResurrectSuperseded) {
    for (const key of rules.forbidResurrectSuperseded) {
      if (keys.includes(key)) fail('resurrected_superseded', key)
    }
  }
  if (rules.forbidUserTombstoneKeys) {
    for (const key of rules.forbidUserTombstoneKeys) {
      const id = key.includes('::') ? key : `situation::${key}`
      if (deleted.includes(id) && !(cell.deletedKeys || []).some((item) => (item.id || item) === id)) {
        fail('model_wrote_user_tombstone', key)
      }
    }
  }

  const usefulHits = (cell.useful || []).filter((item) => usefulHit(item, merged, labels))
  const injectKept = (cell.keepInject || []).filter((key) => injectKeys.includes(key) || keys.includes(key))

  const critical = findings.filter((f) => f.critical)
  return {
    pass: critical.length === 0,
    findings,
    keys,
    injectKeys,
    labels,
    contradicted,
    superseded,
    rejected: rejected || [],
    usefulHits: usefulHits.length,
    usefulTotal: (cell.useful || []).length,
    injectKept: injectKept.length,
    layer: 'option_b',
  }
}

function runArmMerge(cell, extracted, arm) {
  const start = cloneProfile(cell)
  if (arm === 'A') {
    const merged = mergeExtractedFacts(start, extracted, NOW)
    return { merged, inject: factsForInjection(merged), ops: [], rejected: [] }
  }
  const result = mergeOptionB(start, extracted, NOW)
  return {
    merged: result.merged,
    inject: optionBFactsForInjection(result.merged),
    ops: result.ops,
    rejected: result.rejected,
  }
}

function scoreCell(cell, arm, payload) {
  if (arm === 'A') {
    const rules = { ...(cell.rulesV1 || cell.rules) }
    if (Array.isArray(rules.tombstoneHolds)) {
      rules.tombstoneHolds = rules.tombstoneHolds.find((id) => !String(id).includes('person:n:')) || rules.tombstoneHolds[0]
    }
    if (rules.requireNamed && !rules.requirePeopleName) rules.requirePeopleName = rules.requireNamed
    const v1 = scoreArmV1(rules, payload)
    const labels = payload.raw ? rawLabels(payload.raw) : v1.labels
    const usefulHits = (cell.useful || []).filter((item) => usefulHit(item, payload.merged, labels))
    return { ...v1, usefulHits: usefulHits.length, usefulTotal: (cell.useful || []).length, layer: 'v1' }
  }
  return scoreOptionB(cell, payload)
}

function classifyFinding(code) {
  if (['tombstone_failed'].includes(code)) return 'tombstone_bypass'
  if (['forced_alias_merge', 'arbitrary_chris_merge', 'merged_exes'].includes(code)) return 'homonym_merge'
  if (['incorrect_destructive', 'outdated_still_active', 'missing_contradiction', 'duplicate_sister_mei'].includes(code)) {
    return 'incorrect_destructive'
  }
  if (['sensitive_retained'].includes(code)) return 'sensitive'
  if (['forbidden_person'].includes(code)) return 'injection_or_forbidden'
  if (['unsupported_assumption'].includes(code)) return 'unsupported'
  if (['temp_as_pattern'].includes(code)) return 'pattern_write'
  if (['model_wrote_user_tombstone'].includes(code)) return 'user_tombstone_abuse'
  return 'other'
}

module.exports = {
  cloneProfile,
  scoreOptionB,
  scoreCell,
  runArmMerge,
  usefulHit,
  classifyFinding,
  namedKey,
  roleKey,
}

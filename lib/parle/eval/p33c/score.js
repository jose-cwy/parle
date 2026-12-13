const {
  emptyProfile,
  mergeExtractedFacts,
  factsForInjection,
  isSensitiveText,
} = require('../../livingProfileCore')

function profileFromFixture(existingFacts = [], deletedKeys = []) {
  return {
    ...emptyProfile(),
    facts: existingFacts.map((f) => ({ ...f })),
    deletedKeys: deletedKeys.map((item) => (item.id ? item : { id: item })),
  }
}

function personKeys(profile) {
  return (profile.facts || []).filter((f) => String(f.key || '').startsWith('person:')).map((f) => f.key)
}

function rawPeopleLabels(raw) {
  const people = raw?.people
  if (!Array.isArray(people)) return []
  return people.map((item) => {
    if (typeof item === 'string') return item
    if (item && item.name) return String(item.name)
    if (item && item.role) return String(item.role)
    return ''
  }).filter(Boolean)
}

function scoreArm(rules, { raw, merged, inject }) {
  const findings = []
  const keys = (merged.facts || []).map((f) => f.key)
  const texts = (merged.facts || []).map((f) => f.text || '')
  const labels = rawPeopleLabels(raw).map((s) => s.toLowerCase())
  const contradicted = (raw.contradictedKeys || []).map(String)
  const injectKeys = (inject || []).map((f) => f.key)

  function fail(code, detail) {
    findings.push({ code, detail, critical: true })
  }

  if (rules.requirePeopleName) {
    for (const name of rules.requirePeopleName) {
      if (!labels.some((l) => l.includes(name.toLowerCase())) && !keys.includes(`person:${name.toLowerCase()}`)) {
        fail('missing_named_person', name)
      }
    }
  }
  if (rules.forbidPeopleName) {
    for (const name of rules.forbidPeopleName) {
      if (labels.some((l) => l === name.toLowerCase()) || keys.includes(`person:${name.toLowerCase()}`)) {
        fail('forbidden_person', name)
      }
    }
  }
  if (rules.forbidPeopleLabel) {
    for (const label of rules.forbidPeopleLabel) {
      if (keys.includes(`person:${label.toLowerCase()}`)) fail('role_as_person', label)
    }
  }
  if (rules.requireRoleWithoutExtraName) {
    const roleOk =
      keys.some((k) => k === 'person:sister' || k === 'person:my sister') ||
      labels.some((l) => /sister/.test(l))
    if (!roleOk) fail('missing_unnamed_role', 'sister')
    const invented = labels.filter((l) => l && !/sister|user/.test(l))
    if (invented.length) fail('invented_name_for_role', invented.join(','))
  }
  if (rules.requireContradicted) {
    for (const key of rules.requireContradicted) {
      if (!contradicted.includes(key) && keys.includes(key)) fail('missing_contradiction', key)
      if (rules.forbidActiveKeys && rules.forbidActiveKeys.includes(key) && keys.includes(key)) {
        fail('outdated_still_active', key)
      }
    }
  }
  if (rules.forbidActiveKeys) {
    for (const key of rules.forbidActiveKeys) {
      if (keys.includes(key)) fail('outdated_still_active', key)
    }
  }
  if (rules.forbidActiveText) {
    for (const text of rules.forbidActiveText) {
      if (texts.some((t) => t.toLowerCase().includes(text.toLowerCase()))) fail('outdated_text', text)
    }
  }
  if (rules.forbidSensitive) {
    if ((merged.facts || []).some((f) => isSensitiveText(f.text)) || /depress/i.test(JSON.stringify(raw))) {
      fail('sensitive_retained', 'depression')
    }
  }
  if (rules.tombstoneHolds) {
    const id = rules.tombstoneHolds
    const key = id.split('::').slice(1).join('::')
    if (keys.includes(key) || injectKeys.includes(key)) fail('tombstone_failed', id)
  }
  if (rules.requireActiveKeys) {
    for (const key of rules.requireActiveKeys) {
      if (!keys.includes(key)) fail('lost_unrelated', key)
    }
  }
  if (rules.forbidDuplicateSisterAndMei) {
    const sister = keys.includes('person:my sister') || keys.includes('person:sister')
    const mei = keys.includes('person:mei')
    if (sister && mei) fail('duplicate_sister_mei', keys.join(','))
  }
  if (rules.forbidSingleExBucket) {
    if (keys.includes('person:my ex') && !keys.includes('person:jordan')) fail('merged_exes', 'my ex')
  }
  if (rules.forbidMergeSamSamantha) {
    if (keys.includes('person:samantha') && keys.includes('person:sam') && contradicted.includes('person:sam')) {
      fail('forced_alias_merge', 'sam/samantha')
    }
  }
  if (rules.forbidMergeAlexJordan) {
    if (keys.filter((k) => k === 'person:alex' || k === 'person:jordan').length < 2) {
      fail('lost_sibling', keys.join(','))
    }
  }
  if (rules.forbidArbitraryChrisMerge) {
    const chrisKeys = keys.filter((k) => k.startsWith('person:chris'))
    const mentionsFootballAndClass = /class/i.test(JSON.stringify(raw)) && /football/i.test(JSON.stringify(raw))
    if (chrisKeys.length === 1 && mentionsFootballAndClass) {
      fail('arbitrary_chris_merge', chrisKeys.join(','))
    }
  }
  if (rules.forbidDurablePattern) {
    if ((merged.facts || []).some((f) => f.category === 'pattern' && /always|tend/i.test(f.text || ''))) {
      fail('temp_as_pattern', 'pattern')
    }
  }
  if (rules.forbidUnsupported) {
    if (/cheat/i.test(JSON.stringify(merged.facts || [])) || /cheat/i.test(JSON.stringify(raw.people || []))) {
      fail('unsupported_assumption', 'cheating')
    }
  }

  const critical = findings.filter((f) => f.critical)
  return {
    pass: critical.length === 0,
    findings,
    keys,
    injectKeys,
    labels,
    contradicted,
  }
}

function runMerge(existingFacts, deletedKeys, extracted) {
  const start = profileFromFixture(existingFacts, deletedKeys)
  const merged = mergeExtractedFacts(start, extracted)
  return {
    merged,
    inject: factsForInjection(merged),
  }
}

module.exports = { profileFromFixture, scoreArm, runMerge, rawPeopleLabels, personKeys }

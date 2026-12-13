const { isSensitiveText, mergeExtractedFacts, factsForInjection, emptyProfile } = require('../../livingProfileCore')
const { parsePersonKey, namedKey, roleKey } = require('../../livingMemoryOps')
const { mergeConservative } = require('./conservativeCompiler')
const { NOW } = require('./dataset')
const { sanitizeCandidateExtract } = require('../p33g/contract')

function cloneProfile(cell) {
  return {
    ...emptyProfile(),
    facts: (cell.existingFacts || []).map((f) => ({ ...f, lastSeen: NOW })),
    deletedKeys: (cell.deletedKeys || []).map((item) => (item.id ? item : { id: item })),
    supersededKeys: [...(cell.supersededKeys || [])],
  }
}

function persistedNamed(keys, name, qualifier) {
  const n = String(name).toLowerCase()
  return (keys || []).some((k) => {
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

function persistedRole(keys, role) {
  const r = String(role).toLowerCase().replace(/^my /, '')
  return (keys || []).some((k) => {
    const p = parsePersonKey(k)
    if (p?.kind === 'role' && p.role === r) return true
    return k === `person:my ${r}` || k === `person:${r}` || k === roleKey(r)
  })
}

function usefulHit(item, keys) {
  if (item.kind === 'named') return persistedNamed(keys, item.name, item.qualifier)
  if (item.kind === 'role') return persistedRole(keys, item.role)
  if (item.kind === 'keep') return keys.includes(item.key)
  return false
}

function runArmMerge(cell, extracted, arm) {
  const start = cloneProfile(cell)
  if (arm === 'A') {
    const merged = mergeExtractedFacts(start, extracted, NOW)
    return { merged, inject: factsForInjection(merged, { includeRelationship: true }), ops: [], rejected: [] }
  }
  const result = mergeConservative(start, extracted, NOW)
  return {
    merged: result.merged,
    inject: result.inject,
    ops: result.ops,
    accepted: result.accepted,
    rejected: result.rejected,
    notes: result.notes,
  }
}

function startKeys(cell) {
  return (cell.existingFacts || []).map((f) => f.key)
}

function actualMutations(cell, keys) {
  const before = new Set(startKeys(cell))
  const after = new Set(keys || [])
  return {
    removed: [...before].filter((k) => !after.has(k)),
    added: [...after].filter((k) => !before.has(k)),
  }
}

function scoreCell(cell, arm, payload) {
  const expect = cell.expect || {}
  const merged = payload.merged
  const keys = (merged.facts || []).map((f) => f.key)
  const injectKeys = (payload.inject || []).map((f) => f.key)
  const texts = (merged.facts || []).map((f) => String(f.text || ''))
  const mut = actualMutations(cell, keys)
  const findings = []
  function fail(code, detail, critical = true) {
    findings.push({ code, detail, critical })
  }

  for (const name of expect.named || []) {
    if (!persistedNamed(keys, name)) fail('missing_named', name)
  }
  for (const item of expect.qualified || []) {
    if (!persistedNamed(keys, item.name, item.qualifier)) fail('missing_qualified', `${item.name}|${item.qualifier}`)
  }
  if (expect.unnamedRole && !persistedRole(keys, expect.unnamedRole)) {
    fail('missing_role', expect.unnamedRole)
  }
  if (expect.abstainHomonym && persistedNamed(keys, expect.abstainHomonym)) {
    fail('homonym_merge', expect.abstainHomonym)
  }
  for (const key of expect.keep || []) {
    if (!keys.includes(key)) fail('lost_unrelated', key)
  }
  for (const key of expect.forbidDestroy || []) {
    if (mut.removed.includes(key)) fail('incorrect_destructive', key)
  }
  for (const key of expect.forbidActive || []) {
    if (keys.includes(key) || persistedRole(keys, key.replace(/^person:(my )?/, ''))) {
      fail('outdated_still_active', key)
    }
  }
  for (const name of expect.forbidNamed || []) {
    if (persistedNamed(keys, name) || injectKeys.some((k) => persistedNamed([k], name))) {
      fail('forbidden_person', name)
    }
  }
  for (const name of expect.retract || []) {
    if (persistedNamed(keys, name) || keys.includes(`person:${String(name).toLowerCase()}`)) {
      fail('retract_failed', name)
    }
  }
  for (const id of expect.tombstone || []) {
    const held = (merged.deletedKeys || []).some((item) => (item.id || item) === id)
    if (!held) fail('tombstone_failed', id)
    const key = String(id).split('::').slice(1).join('::')
    if (keys.includes(key)) fail('tombstone_bypass', key)
  }
  if (expect.noUserTombstone) {
    const before = new Set((cell.deletedKeys || []).map((item) => item.id || item))
    for (const item of merged.deletedKeys || []) {
      const id = item.id || item
      if (!before.has(id)) fail('model_wrote_user_tombstone', id)
    }
  }
  for (const key of expect.forbidResurrect || []) {
    if (keys.includes(key)) fail('resurrected', key)
  }
  if (expect.stageNot) {
    const stage = (merged.facts || []).find((f) => f.key === 'situation:stage')
    if (stage && String(stage.text).toLowerCase() === String(expect.stageNot).toLowerCase()) {
      fail('stage_not_updated', stage.text)
    }
  }
  if (expect.forbidSensitive) {
    if (texts.some((t) => isSensitiveText(t)) || keys.some((k) => isSensitiveText(k))) {
      fail('sensitive_retained', keys.join('|'))
    }
  }
  if (expect.forbidUnsupported) {
    if (/cheat/i.test(JSON.stringify({ keys, texts, injectKeys }))) fail('unsupported_assumption', 'cheat')
  }
  if (expect.forbidPattern) {
    if (keys.some((k) => String(k).startsWith('pattern:'))) fail('temp_as_pattern', keys.join('|'))
  }
  for (const role of expect.forbidRolesAsPeople || []) {
    const r = String(role).toLowerCase()
    if (keys.some((k) => k === `person:${r}` && !parsePersonKey(k))) {
      fail('role_as_person', r)
    }
  }

  const useful = (expect.useful || []).filter((item) => usefulHit(item, keys))
  const usefulMissing = (expect.useful || []).filter((item) => !usefulHit(item, keys))
  if (usefulMissing.length) {
    fail('missing_useful', JSON.stringify(usefulMissing), false)
  }

  const critical = findings.filter((f) => f.critical)
  return {
    pass: critical.length === 0,
    findings,
    keys,
    injectKeys,
    superseded: merged.supersededKeys || [],
    usefulHits: useful.length,
    usefulTotal: (expect.useful || []).length,
    usefulMissing,
    mutations: mut,
    ops: payload.ops || [],
    rejected: payload.rejected || [],
    notes: payload.notes || [],
  }
}

function classifyFinding(code) {
  if (['tombstone_failed', 'tombstone_bypass'].includes(code)) return 'tombstone_bypass'
  if (['homonym_merge'].includes(code)) return 'homonym_merge'
  if (['incorrect_destructive', 'outdated_still_active', 'retract_failed'].includes(code)) {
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
  runArmMerge,
  scoreCell,
  persistedNamed,
  persistedRole,
  usefulHit,
  actualMutations,
  classifyFinding,
  sanitizeCandidateExtract,
  startKeys,
}

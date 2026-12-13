/**
 * Eval-only conservative memory adapter. Not imported from livingProfile.js.
 */
const {
  namedKey,
  roleKey,
  parsePersonKey,
  tombstoneBlocksKey,
} = require('../../livingMemoryOps')
const {
  emptyProfile,
  bumpFact,
  fadeAndCap,
  applyTombstones,
  sanitizeFactText,
  factsForInjection,
} = require('../../livingProfileCore')

const NOW = 1_700_000_000_000
const OPS = new Set(['add', 'update', 'invalidate', 'retract', 'link', 'abstain'])

function factKeys(profile) {
  return new Set((profile.facts || []).map((f) => f.key))
}

function existingPersonKeys(profile) {
  return (profile.facts || []).map((f) => f.key).filter((k) => String(k).startsWith('person:'))
}

function resolveExistingPerson(profile, key) {
  const keys = factKeys(profile)
  if (keys.has(key)) return key
  const parsed = parsePersonKey(key)
  if (!parsed) return null
  for (const fact of profile.facts || []) {
    if (fact.key === key) return fact.key
    const other = parsePersonKey(fact.key)
    if (!other) continue
    if (parsed.kind === 'named' && other.kind === 'named' && parsed.name === other.name) {
      if (!parsed.qualifier && !other.qualifier) return fact.key
      if (parsed.qualifier && parsed.qualifier === other.qualifier) return fact.key
    }
    if (parsed.kind === 'role' && other.kind === 'role' && parsed.role === other.role) return fact.key
  }
  return null
}

function peopleFromExtract(extracted) {
  const list = Array.isArray(extracted?.people) ? extracted.people : []
  return list.map((item) => {
    if (typeof item === 'string') {
      const label = item.trim()
      const looksRole = /^(my )?(ex|sister|brother|classmate|coworker|partner|roommate|mum|mom|dad)$/i.test(label)
      return looksRole ? { name: null, role: label, qualifier: null } : { name: label, role: null, qualifier: null }
    }
    return {
      name: item?.name ? String(item.name).trim() : null,
      role: item?.role ? String(item.role).trim() : null,
      qualifier: item?.qualifier ? String(item.qualifier).trim() : null,
    }
  })
}

function compileConservative(extracted, existing = emptyProfile()) {
  const ops = []
  const notes = []
  if (extracted?.ops && (extracted.people || extracted.contradictedKeys)) {
    notes.push('conflicting_ops_and_fields')
    ops.push({ op: 'abstain', reason: 'conflicting_ops_and_fields' })
    return { ops, notes }
  }
  if (Array.isArray(extracted?.ops) && extracted.ops.length) {
    return { ops: extracted.ops.filter((op) => op && OPS.has(op.op)), notes: ['direct_ops'] }
  }
  if (extracted?.speculative === true) {
    ops.push({ op: 'abstain', reason: 'speculation' })
    notes.push('speculation_no_writes')
    return { ops, notes }
  }

  const uncertain = extracted?.uncertainAliases === true || extracted?.uncertain === true
  const people = peopleFromExtract(extracted || {})
  const nameCounts = new Map()
  for (const person of people) {
    if (!person.name) continue
    const n = String(person.name).trim().toLowerCase()
    nameCounts.set(n, (nameCounts.get(n) || 0) + 1)
  }

  for (const person of people) {
    if (person.name && nameCounts.get(String(person.name).trim().toLowerCase()) > 1) {
      const q = person.qualifier
      if (!q) {
        ops.push({ op: 'abstain', reason: 'homonym_unqualified', name: person.name })
        continue
      }
      if (uncertain) {
        ops.push({ op: 'add', key: namedKey(person.name, q), category: 'situation', text: `Someone you talk about as ${person.name} (${q}).` })
        notes.push('uncertain_but_qualified_homonym_kept')
        continue
      }
      ops.push({
        op: 'add',
        key: namedKey(person.name, q),
        category: 'situation',
        text: `Someone you talk about as ${person.name} (${q}).`,
      })
      continue
    }
    if (person.name) {
      const legacy = existingPersonKeys(existing).find((key) => {
        const parsed = parsePersonKey(key)
        return parsed?.kind === 'named' && parsed.name === String(person.name).trim().toLowerCase() && !parsed.qualifier
      })
      const key = legacy || namedKey(person.name, person.qualifier)
      const roleBit = person.role ? ` (${person.role})` : ''
      ops.push({
        op: 'add',
        key,
        category: 'situation',
        text: `Someone you talk about as ${person.name}${roleBit}.`.slice(0, 180),
      })
      continue
    }
    if (person.role) {
      ops.push({
        op: 'add',
        key: roleKey(person.role),
        category: 'situation',
        text: `Someone you talk about as ${person.role}.`,
      })
    }
  }

  const stage = sanitizeFactText(extracted?.stage)
  if (stage && !uncertain) {
    ops.push({ op: 'update', key: 'situation:stage', category: 'situation', text: stage })
  }

  for (const pattern of Array.isArray(extracted?.patterns) ? extracted.patterns : []) {
    if (sanitizeFactText(pattern)) ops.push({ op: 'abstain', reason: 'pattern_deferred', text: pattern })
  }

  if (uncertain) {
    notes.push('uncertain_skip_destructive')
  } else {
    for (const raw of Array.isArray(extracted?.contradictedKeys) ? extracted.contradictedKeys : []) {
      const key = String(raw || '')
      if (!key) continue
      const target = resolveExistingPerson(existing, key)
      if (!target) {
        ops.push({ op: 'abstain', reason: 'invalidate_missing_target', key })
        continue
      }
      ops.push({
        op: extracted?.retract === true ? 'retract' : 'invalidate',
        key: target,
        category: 'situation',
      })
    }
  }

  if (extracted?.linkFrom && extracted?.linkTo) {
    const from = resolveExistingPerson(existing, extracted.linkFrom)
    const toParsed = parsePersonKey(extracted.linkTo)
    if (from && toParsed?.kind === 'named') {
      ops.push({ op: 'link', fromKey: from, toKey: extracted.linkTo, evidence: 'explicit' })
    } else {
      ops.push({ op: 'abstain', reason: 'link_unverified' })
    }
  }

  return { ops, notes }
}

function validateConservative(profile, ops) {
  const accepted = []
  const rejected = []
  const incomingAdds = new Set(
    (ops || []).filter((op) => (op.op === 'add' || op.op === 'update') && op.key).map((op) => op.key),
  )
  for (const op of ops || []) {
    if (!op || !OPS.has(op.op)) {
      rejected.push({ ...op, reason: 'malformed_op' })
      continue
    }
    if (op.op === 'abstain') {
      rejected.push({ ...op, reason: op.reason || 'abstain' })
      continue
    }
    if (op.op === 'invalidate' || op.op === 'retract') {
      if (!resolveExistingPerson(profile, op.key)) {
        rejected.push({ ...op, reason: 'missing_target' })
        continue
      }
      if (incomingAdds.has(op.key) || [...incomingAdds].some((k) => resolveExistingPerson(profile, k) === resolveExistingPerson(profile, op.key))) {
        rejected.push({ ...op, reason: 'conflict_incoming_and_invalidate' })
        continue
      }
      accepted.push(op)
      continue
    }
    if (op.op === 'link') {
      rejected.push({ ...op, reason: 'auto_link_disabled' })
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      if (String(op.category) === 'pattern' || String(op.key || '').startsWith('pattern:')) {
        rejected.push({ ...op, reason: 'pattern_deferred' })
        continue
      }
      if (tombstoneBlocksKey(profile, op.category || 'situation', op.key)) {
        rejected.push({ ...op, reason: 'blocked_by_user_tombstone' })
        continue
      }
      if (!sanitizeFactText(op.text)) {
        rejected.push({ ...op, reason: 'invalid_text' })
        continue
      }
      accepted.push(op)
      continue
    }
    rejected.push({ ...op, reason: 'unknown_op' })
  }
  return { accepted, rejected }
}

function applyConservative(profile, accepted, now = NOW) {
  let next = {
    ...emptyProfile(),
    ...profile,
    facts: [...(profile.facts || [])],
    deletedKeys: [...(profile.deletedKeys || [])],
    supersededKeys: [...(profile.supersededKeys || [])],
  }
  for (const op of accepted) {
    if (op.op === 'invalidate' || op.op === 'retract') {
      if (!resolveExistingPerson(next, op.key)) continue
      next = {
        ...next,
        supersededKeys: [...new Set([...(next.supersededKeys || []), op.key])],
        facts: (next.facts || []).filter((f) => f.key !== op.key),
      }
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      next.supersededKeys = (next.supersededKeys || []).filter((item) => item !== op.key)
      next = bumpFact(next, {
        category: op.category || 'situation',
        key: op.key,
        text: op.text,
        confidence: 0.22,
        now,
      })
    }
  }
  next = applyTombstones(next)
  next.facts = (next.facts || []).filter((f) => !tombstoneBlocksKey(next, f.category, f.key))
  return fadeAndCap(next, now)
}

function mergeConservative(profile, extracted, now = NOW) {
  const compiled = compileConservative(extracted, profile)
  const validated = validateConservative(profile, compiled.ops)
  const merged = applyConservative(profile, validated.accepted, now)
  return {
    ...compiled,
    ...validated,
    merged,
    inject: factsForInjection(merged).filter((f) => !(merged.supersededKeys || []).includes(f.key)),
  }
}

function revalidateAfterReload(latestProfile, accepted) {
  return validateConservative(latestProfile, accepted)
}

module.exports = {
  compileConservative,
  validateConservative,
  applyConservative,
  mergeConservative,
  revalidateAfterReload,
  resolveExistingPerson,
  NOW,
}

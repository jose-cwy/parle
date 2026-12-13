/**
 * Option B structured memory operations. Gated — not used by production extract
 * unless PARLE_MEMORY_OPS_B=1 in non-production.
 */
const { isProductionEnv } = require('./devRuntime')
const {
  emptyProfile,
  applyTombstones,
  bumpFact,
  factsForInjection,
  fadeAndCap,
  factIdentity,
  isDeletedIdentity,
  sanitizeFactText,
} = require('./livingProfileCore')

const OPS = new Set(['add', 'update', 'invalidate', 'retract', 'link', 'abstain'])
const ALLOWED_SITUATION_KEYS = new Set(['situation:stage', 'situation:timeline', 'direction:arc'])

function memoryOpsBEnabled(env = process.env) {
  if (isProductionEnv(env)) return false
  const raw = String(env.PARLE_MEMORY_OPS_B || '').trim().toLowerCase()
  return raw === '1' || raw === 'on' || raw === 'true'
}

function norm(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 60)
}

function encodePart(value) {
  return encodeURIComponent(norm(value)).replace(/\./g, '%2E')
}

function namedKey(name, qualifier) {
  const n = encodePart(name)
  if (!n) return null
  const q = qualifier ? encodePart(qualifier) : ''
  return q ? `person:n:${n}|${q}` : `person:n:${n}`
}

function roleKey(role) {
  const r = encodePart(String(role || '').replace(/^my /i, ''))
  if (!r) return null
  return `person:r:${r}`
}

function parsePersonKey(key) {
  const raw = String(key || '')
  if (raw.startsWith('person:n:')) {
    const rest = raw.slice('person:n:'.length)
    const pipe = rest.indexOf('|')
    const name = decodeURIComponent(pipe >= 0 ? rest.slice(0, pipe) : rest)
    const qualifier = pipe >= 0 ? decodeURIComponent(rest.slice(pipe + 1)) : null
    return { kind: 'named', name, qualifier, key: raw }
  }
  if (raw.startsWith('person:r:')) {
    return { kind: 'role', role: decodeURIComponent(raw.slice('person:r:'.length)), key: raw }
  }
  if (raw.startsWith('person:')) {
    const label = raw.slice('person:'.length)
    if (/^my /.test(label) || /^(ex|sister|brother|classmate|coworker|partner|roommate|mum|mom|dad)$/.test(label)) {
      return { kind: 'role', role: label.replace(/^my /, ''), key: raw }
    }
    return { kind: 'named', name: label, qualifier: null, key: raw, legacy: true }
  }
  return null
}

function isAllowedOpKey(key) {
  const value = String(key || '')
  if (ALLOWED_SITUATION_KEYS.has(value)) return true
  if (value.startsWith('person:n:') || value.startsWith('person:r:')) return true
  if (value.startsWith('person:') && !value.startsWith('person:n:') && !value.startsWith('person:r:')) {
    return true
  }
  return false
}

function isNameBearingPattern(text, key) {
  const k = String(key || '')
  if (k.startsWith('person:')) return false
  if (k.startsWith('pattern:person')) return true
  if (k.startsWith('pattern:') && /\bperson:/.test(String(text || ''))) return true
  return false
}

function tombstoneBlocksKey(profile, category, key) {
  if (isDeletedIdentity(profile, category, key)) return true
  const incoming = parsePersonKey(key)
  if (!incoming) return false
  for (const item of profile.deletedKeys || []) {
    const id = typeof item === 'string' ? item : item.id
    const parts = String(id || '').split('::')
    if (parts.length < 2) continue
    const delCat = parts[0]
    const delKey = parts.slice(1).join('::')
    if (delCat && delCat !== category) continue
    if (delKey === key) return true
    const deleted = parsePersonKey(delKey)
    if (!deleted || deleted.kind !== incoming.kind) continue
    if (deleted.kind === 'named' && deleted.name === incoming.name) {
      if (!deleted.qualifier) return true
      if (deleted.qualifier && incoming.qualifier === deleted.qualifier) return true
    }
    if (deleted.kind === 'role' && deleted.role === incoming.role) return true
  }
  return false
}

function isSuperseded(profile, key) {
  return (profile.supersededKeys || []).includes(key)
}

function markSuperseded(profile, key) {
  if (!key || tombstoneBlocksKey(profile, 'situation', key)) return profile
  return {
    ...profile,
    supersededKeys: [...new Set([...(profile.supersededKeys || []), key])],
    facts: (profile.facts || []).filter((f) => f.key !== key),
  }
}

function clearSuperseded(profile, key) {
  return {
    ...profile,
    supersededKeys: (profile.supersededKeys || []).filter((item) => item !== key),
  }
}

function aliasesForConflict(key) {
  const parsed = parsePersonKey(key)
  const out = new Set([String(key || ''), String(key || '').replace(/^[^:]+::/, '')])
  if (!parsed) return out
  if (parsed.kind === 'named' && parsed.name) {
    out.add(`person:${parsed.name}`)
    out.add(namedKey(parsed.name, parsed.qualifier))
    out.add(namedKey(parsed.name))
  }
  if (parsed.kind === 'role' && parsed.role) {
    out.add(roleKey(parsed.role))
    out.add(`person:${parsed.role}`)
    out.add(`person:my ${parsed.role}`)
  }
  return out
}

function peopleFromExtract(extracted) {
  const list = Array.isArray(extracted.people) ? extracted.people : []
  return list.map((item) => {
    if (typeof item === 'string') {
      const label = item.trim()
      const looksRole = /^(my )?(ex|sister|brother|classmate|coworker|partner|roommate|mum|mom|dad)$/i.test(label)
      return looksRole
        ? { name: null, role: label, qualifier: null }
        : { name: label, role: null, qualifier: null }
    }
    return {
      name: item?.name ? String(item.name).trim() : null,
      role: item?.role ? String(item.role).trim() : null,
      qualifier: item?.qualifier ? String(item.qualifier).trim() : null,
    }
  })
}

function qualifyFromRole(role) {
  const r = norm(role)
  if (['class', 'classmate', 'from class'].includes(r)) return 'class'
  if (['football', 'from football'].includes(r)) return 'football'
  if (['coworker', 'work'].includes(r)) return 'work'
  return null
}

function compileExtractToOps(extracted, existing = emptyProfile()) {
  if (extracted && extracted.ops) return Array.isArray(extracted.ops) ? extracted.ops : []
  const ops = []
  if (extracted?.uncertainAliases === true || extracted?.uncertain === true) {
    return [{ op: 'abstain', reason: 'ambiguous_alias' }]
  }
  if (extracted?.speculative === true) {
    return [{ op: 'abstain', reason: 'speculation' }]
  }

  const people = peopleFromExtract(extracted || {})
  const nameCounts = new Map()
  for (const person of people) {
    if (!person.name) continue
    const n = norm(person.name)
    nameCounts.set(n, (nameCounts.get(n) || 0) + 1)
  }

  const incoming = new Set()
  for (const person of people) {
    if (person.name && nameCounts.get(norm(person.name)) > 1) {
      const q = person.qualifier || qualifyFromRole(person.role)
      if (!q) {
        ops.push({ op: 'abstain', reason: 'homonym_unqualified', name: person.name })
        continue
      }
      const key = namedKey(person.name, q)
      incoming.add(key)
      ops.push({
        op: 'add',
        key,
        category: 'situation',
        text: `Someone you talk about as ${person.name} (${q}).`,
      })
      continue
    }
    if (person.name) {
      const key = namedKey(person.name, person.qualifier)
      incoming.add(key)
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
      const key = roleKey(person.role)
      incoming.add(key)
      ops.push({
        op: 'add',
        key,
        category: 'situation',
        text: `Someone you talk about as ${person.role}.`,
      })
    }
  }

  const stage = sanitizeFactText(extracted?.stage)
  if (stage) {
    incoming.add('situation:stage')
    ops.push({ op: 'update', key: 'situation:stage', category: 'situation', text: stage })
  }
  const timeline = sanitizeFactText(extracted?.timeline)
  if (timeline) {
    incoming.add('situation:timeline')
    ops.push({ op: 'update', key: 'situation:timeline', category: 'situation', text: timeline })
  }
  const direction = sanitizeFactText(extracted?.direction)
  if (direction) {
    incoming.add('direction:arc')
    ops.push({ op: 'update', key: 'direction:arc', category: 'direction', text: direction })
  }

  for (const pattern of Array.isArray(extracted?.patterns) ? extracted.patterns.slice(0, 6) : []) {
    const text = sanitizeFactText(pattern)
    if (!text) continue
    ops.push({
      op: 'abstain',
      reason: extracted?.oneOff || /one-off|one off|not something .+ always/i.test(text) ? 'temporary_event' : 'pattern_not_in_option_b',
      text,
    })
  }

  const contradicted = Array.isArray(extracted?.contradictedKeys) ? extracted.contradictedKeys : []
  for (const raw of contradicted) {
    const key = String(raw || '')
    if (!key) continue
    if (incoming.has(key)) continue
    const hit = [...aliasesForConflict(key)].some((item) => incoming.has(item))
    if (hit) {
      ops.push({ op: 'abstain', reason: 'conflict_incoming_and_invalidate', key })
      continue
    }
    if (extracted?.retract === true || (extracted?.people && extracted.people.length === 0 && /person:/.test(key))) {
      ops.push({ op: 'retract', key, category: 'situation' })
      continue
    }
    ops.push({ op: 'invalidate', key, category: 'situation' })
  }

  if (extracted?.linkFrom && extracted?.linkTo) {
    ops.push({ op: 'link', fromKey: extracted.linkFrom, toKey: extracted.linkTo, evidence: 'explicit' })
  } else if (extracted?.explicitLink !== false) {
    for (const person of people) {
      const role = norm(person.role).replace(/^my /, '')
      if (!person.name || !role) continue
      const roleKeys = (existing.facts || [])
        .map((f) => f.key)
        .filter((key) => {
          const parsed = parsePersonKey(key)
          return parsed && parsed.kind === 'role' && parsed.role === role
        })
      if (roleKeys.length === 1) {
        ops.push({
          op: 'link',
          fromKey: roleKeys[0],
          toKey: namedKey(person.name, person.qualifier),
          evidence: 'named_with_matching_role',
        })
      } else if (roleKeys.length > 1) {
        ops.push({ op: 'abstain', reason: 'ambiguous_role_link', role })
      }
    }
  }

  return ops
}

function validateOperations(profile, ops) {
  const list = Array.isArray(ops) ? ops : []
  const accepted = []
  const rejected = []
  const incomingAdds = new Set(
    list.filter((op) => (op.op === 'add' || op.op === 'update') && op.key).flatMap((op) => [...aliasesForConflict(op.key)]),
  )
  const invalidationAliases = new Set(
    list
      .filter((op) => (op.op === 'invalidate' || op.op === 'retract') && op.key)
      .flatMap((op) => [...aliasesForConflict(op.key)]),
  )
  const conflictedIdentities = new Set([...incomingAdds].filter((item) => invalidationAliases.has(item)))

  for (const op of list) {
    if (!op || !OPS.has(op.op)) {
      rejected.push({ ...(op || {}), op: op?.op, reason: 'malformed_op' })
      continue
    }
    if (op.op === 'abstain') {
      rejected.push({ ...op, reason: op.reason || 'abstain' })
      continue
    }
    if (op.speculative === true || op.unsupported === true) {
      rejected.push({ ...op, reason: 'speculation' })
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      if (!op.key || !isAllowedOpKey(op.key) || String(op.category || 'situation') === 'pattern' || isNameBearingPattern(op.text, op.key)) {
        rejected.push({ ...op, reason: 'unsupported_key' })
        continue
      }
      if (!sanitizeFactText(op.text)) {
        rejected.push({ ...op, reason: 'invalid_text' })
        continue
      }
      if (tombstoneBlocksKey(profile, op.category || 'situation', op.key)) {
        rejected.push({ ...op, reason: 'blocked_by_user_tombstone' })
        continue
      }
      if ([...aliasesForConflict(op.key)].some((item) => conflictedIdentities.has(item))) {
        rejected.push({ ...op, reason: 'conflict_incoming_and_invalidate' })
        continue
      }
      accepted.push(op)
      continue
    }
    if (op.op === 'invalidate' || op.op === 'retract') {
      if (!op.key) {
        rejected.push({ ...op, reason: 'malformed_op' })
        continue
      }
      if ([...aliasesForConflict(op.key)].some((item) => conflictedIdentities.has(item) || incomingAdds.has(item))) {
        rejected.push({ ...op, reason: 'conflict_incoming_and_invalidate' })
        continue
      }
      accepted.push(op)
      continue
    }
    if (op.op === 'link') {
      if (!op.fromKey || !op.toKey || op.fromKey === op.toKey) {
        rejected.push({ ...op, reason: 'invalid_link' })
        continue
      }
      const fromParsed = parsePersonKey(op.fromKey)
      const toParsed = parsePersonKey(op.toKey)
      if (!fromParsed || fromParsed.kind !== 'role' || !toParsed || toParsed.kind !== 'named') {
        rejected.push({ ...op, reason: 'invalid_link' })
        continue
      }
      const matches = (profile.facts || []).filter((f) => {
        const parsed = parsePersonKey(f.key)
        return parsed && parsed.kind === 'role' && parsed.role === fromParsed.role
      })
      if (matches.length !== 1 || matches[0].key !== op.fromKey) {
        rejected.push({ ...op, reason: 'ambiguous_or_missing_link_target' })
        continue
      }
      if (tombstoneBlocksKey(profile, 'situation', op.toKey)) {
        rejected.push({ ...op, reason: 'blocked_by_user_tombstone' })
        continue
      }
      accepted.push(op)
      continue
    }
    rejected.push({ ...op, reason: 'unknown_op' })
  }
  return { accepted, rejected }
}

function applyValidatedOps(profile, accepted, now = Date.now()) {
  let next = {
    ...emptyProfile(),
    ...profile,
    facts: [...(profile.facts || [])],
    deletedKeys: [...(profile.deletedKeys || [])],
    supersededKeys: [...(profile.supersededKeys || [])],
  }
  for (const op of accepted) {
    if (op.op === 'invalidate' || op.op === 'retract') {
      next = markSuperseded(next, op.key)
      const parsed = parsePersonKey(op.key)
      if (parsed?.legacy) next = markSuperseded(next, namedKey(parsed.name, parsed.qualifier))
      continue
    }
    if (op.op === 'link') {
      next = markSuperseded(next, op.fromKey)
      next = clearSuperseded(next, op.toKey)
      next = bumpFact(next, {
        category: 'situation',
        key: op.toKey,
        text: op.text || `Someone you talk about as ${parsePersonKey(op.toKey)?.name || 'them'}.`,
        confidence: 0.22,
        now,
      })
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      next = clearSuperseded(next, op.key)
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
  next.facts = (next.facts || []).filter((f) => !tombstoneBlocksKey(next, f.category, f.key) && !isSuperseded(next, f.key))
  return fadeAndCap(next, now)
}

function applyMemoryOperations(profile, ops, now = Date.now()) {
  const { accepted, rejected } = validateOperations(profile, ops)
  return {
    merged: applyValidatedOps(profile, accepted, now),
    accepted,
    rejected,
  }
}

function mergeOptionB(profile, extracted, now = Date.now()) {
  const ops = compileExtractToOps(extracted, profile)
  const result = applyMemoryOperations(profile, ops, now)
  return {
    ...result,
    ops,
    inject: factsForInjection(result.merged).filter((f) => !isSuperseded(result.merged, f.key)),
  }
}

function optionBFactsForInjection(profile, opts) {
  return factsForInjection(profile, opts).filter((f) => !isSuperseded(profile, f.key) && !tombstoneBlocksKey(profile, f.category, f.key))
}

module.exports = {
  OPS: [...OPS],
  memoryOpsBEnabled,
  norm,
  namedKey,
  roleKey,
  parsePersonKey,
  tombstoneBlocksKey,
  isSuperseded,
  markSuperseded,
  compileExtractToOps,
  validateOperations,
  applyValidatedOps,
  applyMemoryOperations,
  mergeOptionB,
  optionBFactsForInjection,
  factIdentity,
}

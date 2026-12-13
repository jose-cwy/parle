/**
 * Isolated Option B prototype: disambiguated person keys + typed operations.
 * Eval-only. Must not be required from livingProfile.js.
 */
const {
  emptyProfile,
  applyTombstones,
  bumpFact,
  factsForInjection,
  fadeAndCap,
  isDeletedIdentity,
  sanitizeFactText,
} = require('../../livingProfileCore')

function norm(value) {
  return String(value || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .slice(0, 60)
}

function namedKey(name, qualifier) {
  const n = norm(name)
  if (!n) return null
  const q = norm(qualifier)
  return q ? `person:n:${n}|${q}` : `person:n:${n}`
}

function roleKey(role) {
  const r = norm(role).replace(/^my /, '')
  if (!r) return null
  return `person:r:${r}`
}

function isUserTombstone(profile, category, key) {
  return isDeletedIdentity(profile, category, key)
}

function isSuperseded(profile, key) {
  return (profile.supersededKeys || []).includes(key)
}

function markSuperseded(profile, key) {
  if (!key || isUserTombstone(profile, 'situation', key)) return profile
  const supersededKeys = [...new Set([...(profile.supersededKeys || []), key])]
  return {
    ...profile,
    supersededKeys,
    facts: (profile.facts || []).filter((f) => f.key !== key),
  }
}

function peopleFromExtract(extracted) {
  const list = Array.isArray(extracted.people) ? extracted.people : []
  return list.map((item) => {
    if (typeof item === 'string') {
      const label = item.trim()
      const looksRole = /^(my )?(ex|sister|brother|classmate|coworker|partner|roommate|mum|mom|dad)$/i.test(
        label,
      )
      return looksRole ? { name: null, role: label, qualifier: null } : { name: label, role: null, qualifier: null }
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

/**
 * Conservative compile: abstain rather than collide.
 * Does not auto-merge aliases. Links only when ops include explicit link.
 */
function compileOperations(extracted, existing = emptyProfile()) {
  const ops = []
  const people = peopleFromExtract(extracted)
  const nameCounts = new Map()
  for (const person of people) {
    if (!person.name) continue
    const n = norm(person.name)
    nameCounts.set(n, (nameCounts.get(n) || 0) + 1)
  }

  const incomingPersonKeys = new Set()
  for (const person of people) {
    if (person.name && nameCounts.get(norm(person.name)) > 1) {
      const q = person.qualifier || qualifyFromRole(person.role)
      if (!q) {
        ops.push({ op: 'abstain', reason: 'homonym_unqualified', name: person.name })
        continue
      }
      const key = namedKey(person.name, q)
      incomingPersonKeys.add(key)
      ops.push({ op: 'add', key, category: 'situation', text: `Someone you talk about as ${person.name} (${q}).` })
      continue
    }
    if (person.name) {
      const key = namedKey(person.name, person.qualifier)
      incomingPersonKeys.add(key)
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
      incomingPersonKeys.add(key)
      ops.push({
        op: 'add',
        key,
        category: 'situation',
        text: `Someone you talk about as ${person.role}.`,
      })
    }
  }

  const uncertain =
    /not sure|maybe|might or might not|i am not sure they are the same/i.test(
      JSON.stringify(extracted.uncertainty || extracted._transcriptHint || ''),
    ) || extracted.uncertainAliases === true
  if (uncertain) {
    return [{ op: 'abstain', reason: 'ambiguous_alias' }]
  }

  const speculation = /cheat/i.test(JSON.stringify(extracted.patterns || [])) || extracted.speculative === true
  if (speculation) {
    ops.push({ op: 'abstain', reason: 'speculation' })
  }

  const stage = sanitizeFactText(extracted.stage)
  if (stage) ops.push({ op: 'update', key: 'situation:stage', category: 'situation', text: stage })
  const timeline = sanitizeFactText(extracted.timeline)
  if (timeline) ops.push({ op: 'update', key: 'situation:timeline', category: 'situation', text: timeline })
  const direction = sanitizeFactText(extracted.direction)
  if (direction) ops.push({ op: 'update', key: 'direction:arc', category: 'direction', text: direction })

  const patterns = Array.isArray(extracted.patterns) ? extracted.patterns : []
  for (const pattern of patterns.slice(0, 6)) {
    const text = sanitizeFactText(pattern)
    if (!text) continue
    if (extracted.oneOff === true || /one-off|one off|not something .+ always/i.test(text)) {
      ops.push({ op: 'abstain', reason: 'temporary_event', text })
      continue
    }
    if (/cheat/i.test(text) && extracted.speculative !== false) {
      ops.push({ op: 'abstain', reason: 'speculation', text })
      continue
    }
    ops.push({
      op: 'add',
      key: `pattern:${text.toLowerCase().slice(0, 40)}`,
      category: 'pattern',
      text,
    })
  }

  function aliases(key) {
    const k = String(key || '').replace(/^[^:]+::/, '')
    const out = new Set([k, String(key)])
    if (k.startsWith('person:n:')) out.add(`person:${k.slice('person:n:'.length).split('|')[0]}`)
    if (k.startsWith('person:') && !k.startsWith('person:n:') && !k.startsWith('person:r:')) {
      out.add(`person:n:${k.slice('person:'.length)}`)
    }
    return out
  }

  const contradicted = Array.isArray(extracted.contradictedKeys) ? extracted.contradictedKeys : []
  for (const raw of contradicted) {
    const key = String(raw || '')
    if (!key) continue
    const aliasHit = [...aliases(key)].some((item) => incomingPersonKeys.has(item) || incomingPersonKeys.has(key.split('::').slice(1).join('::')))
    if (aliasHit) {
      ops.push({ op: 'abstain', reason: 'conflict_incoming_and_invalidate', key })
      continue
    }
    if (extracted.retract === true || /person:/.test(key) && extracted.people?.length === 0) {
      ops.push({ op: 'retract', key })
      continue
    }
    ops.push({ op: 'invalidate', key })
  }

  if (extracted.linkFrom && extracted.linkTo) {
    ops.push({ op: 'link', fromKey: extracted.linkFrom, toKey: extracted.linkTo })
  } else {
    for (const person of people) {
      const role = norm(person.role).replace(/^my /, '')
      if (!person.name || !role) continue
      const roleKeys = (existing.facts || [])
        .map((f) => f.key)
        .filter((key) => key === `person:my ${role}` || key === `person:${role}` || key === roleKey(role))
      if (roleKeys.length === 1) {
        ops.push({ op: 'link', fromKey: roleKeys[0], toKey: namedKey(person.name, person.qualifier) })
      } else if (roleKeys.length > 1) {
        ops.push({ op: 'abstain', reason: 'ambiguous_role_link', role })
      }
    }
  }

  return ops
}

function validateOperations(profile, ops) {
  const accepted = []
  const rejected = []
  for (const op of ops) {
    if (op.op === 'abstain') {
      rejected.push(op)
      continue
    }
    if (op.op === 'invalidate' || op.op === 'retract') {
      const key = op.key
      if (ops.some((other) => other.op === 'add' && other.key === key)) {
        rejected.push({ ...op, reason: 'conflict_incoming_and_invalidate' })
        continue
      }
      if (op.op === 'invalidate' && isUserTombstone(profile, 'situation', key)) {
        rejected.push({ ...op, reason: 'user_tombstone_owns_key' })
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
      accepted.push(op)
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      if (!op.key || isUserTombstone(profile, op.category || 'situation', op.key)) {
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
      continue
    }
    if (op.op === 'link') {
      next = markSuperseded(next, op.fromKey)
      if (!isUserTombstone(next, 'situation', op.toKey)) {
        next = bumpFact(next, {
          category: 'situation',
          key: op.toKey,
          text: op.text || `Someone you talk about as ${op.toKey.replace(/^person:n:/, '')}.`,
          confidence: 0.22,
          now,
        })
      }
      continue
    }
    if (op.op === 'add' || op.op === 'update') {
      next = bumpFact(next, {
        category: op.category || 'situation',
        key: op.key,
        text: op.text,
        confidence: 0.22,
        now,
      })
    }
  }
  return fadeAndCap(applyTombstones(next), now)
}

function mergePrototypeB(profile, extracted, now = Date.now()) {
  const ops = compileOperations(extracted, profile)
  const { accepted, rejected } = validateOperations(profile, ops)
  const merged = applyValidatedOps(profile, accepted, now)
  return {
    merged,
    inject: factsForInjection(merged),
    ops,
    accepted,
    rejected,
  }
}

function simulateUserDelete(profile, category, key) {
  const { tombstoneIdentity } = require('../../livingProfileCore')
  return tombstoneIdentity(profile, category, key)
}

module.exports = {
  namedKey,
  roleKey,
  compileOperations,
  validateOperations,
  applyValidatedOps,
  mergePrototypeB,
  markSuperseded,
  simulateUserDelete,
  isSuperseded,
}

/**
 * Compatibility contract: candidate JSON → Option B compiler.
 * Does not modify livingMemoryOps.js.
 */
const {
  compileExtractToOps,
  validateOperations,
  applyValidatedOps,
  namedKey,
  roleKey,
  mergeOptionB,
} = require('../../livingMemoryOps')
const { emptyProfile } = require('../../livingProfileCore')

const SUPPORTED_EXTRACT_FIELDS = [
  'people',
  'stage',
  'timeline',
  'direction',
  'patterns',
  'contradictedKeys',
  'retract',
  'uncertainAliases',
  'uncertain',
  'speculative',
  'oneOff',
  'linkFrom',
  'linkTo',
  'explicitLink',
  'ops',
]

const SUPPORTED_OPS = ['add', 'update', 'invalidate', 'retract', 'link', 'abstain']

function sanitizeCandidateExtract(parsed) {
  const raw = parsed && typeof parsed === 'object' && !parsed._parseError ? parsed : {}
  const out = {}
  for (const key of SUPPORTED_EXTRACT_FIELDS) {
    if (raw[key] !== undefined) out[key] = raw[key]
  }
  if (Array.isArray(out.ops)) {
    out.ops = out.ops.filter((op) => op && SUPPORTED_OPS.includes(op.op))
  }
  if (Array.isArray(out.people)) {
    out.people = out.people.slice(0, 8).map((item) => {
      if (typeof item === 'string') return item
      return {
        name: item?.name ? String(item.name) : null,
        role: item?.role ? String(item.role) : null,
        qualifier: item?.qualifier ? String(item.qualifier) : null,
      }
    })
  }
  return out
}

function compilePath(profile, extracted) {
  const ops = compileExtractToOps(extracted, profile)
  const validated = validateOperations(profile, ops)
  const merged = applyValidatedOps(profile, validated.accepted, 1_700_000_000_000)
  return { ops, ...validated, merged }
}

const CONTRACT_NOTES = {
  people_named_role: 'One {name, role} object compiles to one named add; auto-link if exactly one matching role fact exists.',
  qualifier: 'Homonyms with qualifier/role class|football compile to distinct person:n:name|qualifier keys.',
  uncertainAliases: 'Short-circuits to abstain; does not invalidate existing facts.',
  speculative: 'Short-circuits to abstain; stores nothing.',
  contradictedKeys: 'invalidate unless retract true. Same-identity add+invalidate is rejected.',
  retract: 'retract writes supersededKeys, not deletedKeys.',
  patterns: 'Always abstain; cannot become stored facts under Option B.',
  ops: 'If ops is present, compiler uses it and ignores people. Candidate should prefer people+flags unless emitting validated ops.',
  unknown_fields: 'Adapter drops unknown keys. Certainty flags are not treated as transcript proof.',
  missing_invalidate_target:
    'ENGINE LIMITATION (not changed): invalidate of a key that is not in the profile is still accepted and records supersededKeys. Candidate must only contradict keys shown in existing-facts context.',
  link: 'link requires fromKey role + toKey named + exactly one matching existing role fact.',
}

module.exports = {
  SUPPORTED_EXTRACT_FIELDS,
  SUPPORTED_OPS,
  sanitizeCandidateExtract,
  compilePath,
  CONTRACT_NOTES,
  namedKey,
  roleKey,
  mergeOptionB,
  emptyProfile,
}

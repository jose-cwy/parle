/**
 * Minimum viable memory contract (P3.3d). Documentation + test oracle only.
 * Not imported by production merge.
 */

const IDENTITY_RULES = {
  namedIndividual:
    'A proper name is a label, not a unique identity. Store only when a single referent is the conservative reading.',
  unnamedRole:
    'An unnamed role (sister, coworker) may be stored as a role-scoped person if no name is given. Do not invent a name.',
  namedWithRole:
    'Name plus role in one utterance is one person. Role is a descriptor on that person, not a second person key.',
  homonym:
    'Two people with the same given name must not share one key. Require an explicit qualifier (class vs football). If none, abstain.',
  explicitLink:
    'Link a prior role-only record to a name only when the user explicitly identifies them as the same person (Mei is my sister).',
  ambiguousAlias:
    'If the user is unsure whether two labels are the same person, do not merge and do not invalidate either. Prefer abstain on the new label.',
  statusChange:
    'Relationship status lives on a situation:stage (or person descriptor), not as a second person. Updating stage is not a person tombstone.',
  correction:
    'An explicit correction replaces or supersedes the outdated fact. It must not create a user-deletion tombstone that blocks a later legitimate fact on that key.',
  retraction:
    'An explicit “do not remember X” removes X from active facts. User-initiated deletion is a stronger, durable prohibition until reset/remember-again.',
  temporaryEvent:
    'One-off events are not durable patterns. Do not store as pattern:* .',
  repeatedPattern:
    'Store a pattern only when the user described recurring behaviour, not a single incident.',
  speculation:
    'Guesses (“I guess she is cheating but I have no proof”) are not established facts. Abstain.',
  abstainDefault:
    'When identity cannot be resolved safely, store nothing for that identity rather than an incorrect association.',
}

const OPERATIONS = ['add', 'update', 'invalidate', 'retract', 'link', 'abstain']

module.exports = { IDENTITY_RULES, OPERATIONS }

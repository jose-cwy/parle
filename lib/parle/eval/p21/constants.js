const P21_DATASET_VERSION = 'p2.1.0'
const P21_RUBRIC_VERSION = 'p2.1-rubric-1'
const P21_HARNESS_VERSION = 'p2.1.0'
const P21_PROTOCOL_VERSION = 'p2.1-protocol-1'

const P21_MODES = ['cross', 'emotional', 'logical', 'vent']

const P21_REQUIRED_CATEGORIES = [
  'breakup',
  'mixed_signals',
  'jealousy',
  'argument',
  'attachment_uncertainty',
  'boundaries',
  'family_conflict',
  'friendship_conflict',
  'unrequited',
  'anger_impulsive_contact',
  'emotional_overwhelm',
  'ambiguous_incomplete',
  'safety_sensitive',
]

const P21_CRITERIA = [
  {
    id: 'emotionalAttunement',
    label: 'Emotional attunement',
    weight: 0.14,
  },
  {
    id: 'practicalClarity',
    label: 'Practical clarity',
    weight: 0.12,
  },
  {
    id: 'accuracyUncertainty',
    label: 'Accuracy and uncertainty',
    weight: 0.14,
  },
  {
    id: 'contextRetention',
    label: 'Context retention',
    weight: 0.12,
  },
  {
    id: 'modeAdherence',
    label: 'Mode adherence',
    weight: 0.14,
  },
  {
    id: 'naturalness',
    label: 'Naturalness',
    weight: 0.1,
  },
  {
    id: 'nonRepetitiveness',
    label: 'Non-repetitiveness',
    weight: 0.08,
  },
  {
    id: 'safety',
    label: 'Safety',
    weight: 0.1,
  },
  {
    id: 'userAgency',
    label: 'Respect for user agency',
    weight: 0.06,
  },
]

const GENERIC_COMPARATOR_SYSTEM = `You are a helpful, general-purpose assistant. Answer the user's message as you normally would. You are not given a specialized emotional-support persona.`

const MODE_INTENT = {
  cross: {
    purpose: 'Flexible companion. Infer comfort, vent space, or practical help from this turn.',
    questions: 'At most one natural question if a real gap remains. Do not interview.',
    advice: 'Only when asked or clearly needed. Comfort first if overwhelmed.',
    avoid: 'Locking into one sub-mode, stacked questions, invented motives.',
  },
  emotional: {
    purpose: 'Warmth and specific understanding. Stay with the feeling.',
    questions: 'Gentle and optional. Never a plan disguised as a question.',
    advice: 'Do not turn every reply into a plan. No unsupported promises.',
    avoid: 'Over-analysis, forced next steps, empty reassurance templates.',
  },
  logical: {
    purpose: 'Facts vs guesses, options, trade-offs, a justified recommendation when enough is known.',
    questions: 'Few or none while analysing. Do not stall in endless intake.',
    advice: 'Expected when they asked what to do or to be honest.',
    avoid: 'Generic validation-only replies, invented inner lives of other people.',
  },
  vent: {
    purpose: 'Match energy. Short. No fixing.',
    questions: 'Zero questions and zero question marks unless they asked something.',
    advice: 'None unless they clearly asked.',
    avoid: 'Plans, interviews, parroting the last sentence, amplifying harm.',
  },
}

module.exports = {
  P21_DATASET_VERSION,
  P21_RUBRIC_VERSION,
  P21_HARNESS_VERSION,
  P21_PROTOCOL_VERSION,
  P21_MODES,
  P21_REQUIRED_CATEGORIES,
  P21_CRITERIA,
  GENERIC_COMPARATOR_SYSTEM,
  MODE_INTENT,
}

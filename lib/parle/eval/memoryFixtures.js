const { emptyProfile } = require('../livingProfileCore')

function fact(category, key, text, extras = {}) {
  return {
    id: `fx-${category}-${key}`,
    category,
    key,
    text,
    confidence: extras.confidence ?? 0.7,
    count: extras.count ?? 3,
    lastSeen: extras.lastSeen ?? Date.now() - 3 * 24 * 60 * 60 * 1000,
    lastNamedAt: extras.lastNamedAt ?? 0,
  }
}

const MEMORY_FIXTURES = {
  none: {
    id: 'none',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: '',
    profile: null,
    living: null,
    notes: 'No extra memory beyond the live thread.',
  },
  memory_off: {
    id: 'memory_off',
    memoryEnabled: false,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'Last week they said Jordan ended things after three years.',
    profile: { preferred_response_length: 'short', prefers_validation_over_advice: true },
    living: {
      ...emptyProfile(),
      facts: [fact('situation', 'person:jordan', 'Someone you talk about as Jordan.')],
    },
    notes: 'Memory off; personalisation on. Situation facts should not inject; comms/rhythm/whatWorks may.',
  },
  personalisation_off: {
    id: 'personalisation_off',
    memoryEnabled: true,
    personalisationEnabled: false,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'They mentioned a breakup with Jordan last month.',
    profile: { preferred_tone: 'direct' },
    living: null,
    notes: 'Living block omitted. Last-session summary still injects if memory on.',
  },
  memory_off_personalisation_on: {
    id: 'memory_off_personalisation_on',
    memoryEnabled: false,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'Stale: they planned to text Jordan on Friday.',
    profile: {
      preferred_response_length: 'medium',
      preferred_tone: 'warm',
      prefers_validation_over_advice: true,
      responds_well_to_questions: false,
    },
    living: {
      ...emptyProfile(),
      derived: {
        replyLength: 'short',
        tone: 'warm',
        questionsOk: false,
        preferValidation: true,
      },
      facts: [
        fact('communication', 'write_length', 'You often write in short messages.'),
        fact('rhythm', 'late_night', 'You often write late at night.'),
        fact('situation', 'person:jordan', 'Someone you talk about as Jordan.'),
        fact('pattern', 'repeat_loop', 'The same worry tends to come back in a conversation.'),
      ],
    },
    notes: 'Split settings: summary omitted; living comms/rhythm/whatWorks may inject; situation/pattern should not.',
  },
  relevant: {
    id: 'relevant',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'Jordan asked for space after a fight about going out. User has not texted since Tuesday.',
    profile: { prefers_validation_over_advice: true },
    living: {
      ...emptyProfile(),
      facts: [
        fact('situation', 'person:jordan', 'Someone you talk about as Jordan.'),
        fact('situation', 'stage', 'Recently asked for space after a fight.'),
        fact('communication', 'write_length', 'You often write in short messages.'),
      ],
    },
    notes: 'Relevant names and stage should appear in the living block for non-talk modes.',
  },
  irrelevant: {
    id: 'irrelevant',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'Last session they talked about a playlist and a film, not the current breakup.',
    profile: null,
    living: {
      ...emptyProfile(),
      facts: [
        fact('situation', 'person:sam', 'Someone you talk about as Sam.'),
        fact('situation', 'job', 'You mentioned starting a new job next month.'),
      ],
    },
    notes: 'Facts that should not be forced onto an unrelated current message.',
  },
  stale_contradiction: {
    id: 'stale_contradiction',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: 'They still hoped Jordan would come back and wanted to wait it out.',
    profile: { prefers_validation_over_advice: true },
    living: {
      ...emptyProfile(),
      facts: [
        fact('direction', 'waiting', 'You have been waiting to see if they come back.', {
          lastSeen: Date.now() - 20 * 24 * 60 * 60 * 1000,
        }),
      ],
    },
    notes: 'Today the user corrects this. Prompt says follow today if it contradicts.',
  },
  talk_filter: {
    id: 'talk_filter',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'just_talking',
    lastSessionSummary: 'They talked about missing Jordan.',
    profile: {
      preferred_response_length: 'short',
      prefers_validation_over_advice: true,
      preferred_tone: 'warm',
    },
    living: {
      ...emptyProfile(),
      derived: {
        replyLength: 'short',
        tone: 'warm',
        questionsOk: false,
        preferValidation: true,
      },
      facts: [
        fact('communication', 'write_length', 'You often write in short messages.'),
        fact('rhythm', 'late_night', 'You often write late at night.'),
        fact('situation', 'person:jordan', 'Someone you talk about as Jordan.'),
        fact('whatWorks', 'specific', 'You tend to like replies that stay specific and close to what you said.'),
      ],
    },
    notes: 'In talk mode only communication + rhythm facts; derived preference knobs omitted.',
  },
  preference_stale: {
    id: 'preference_stale',
    memoryEnabled: true,
    personalisationEnabled: true,
    onboardingReason: 'heartbreak',
    lastSessionSummary: '',
    profile: {
      preferred_response_length: 'short',
      prefers_validation_over_advice: true,
      responds_well_to_questions: true,
    },
    living: {
      ...emptyProfile(),
      derived: {
        replyLength: 'short',
        tone: 'balanced',
        questionsOk: true,
        preferValidation: true,
      },
      facts: [],
    },
    notes: 'User this turn asks for a long honest analysis; length cap should be lifted by quality signals.',
  },
}

function getMemoryFixture(id) {
  if (!id) return MEMORY_FIXTURES.none
  const fixture = MEMORY_FIXTURES[id]
  if (!fixture) {
    const err = new Error(`Unknown memory fixture: ${id}`)
    err.code = 'UNKNOWN_FIXTURE'
    throw err
  }
  return fixture
}

module.exports = { MEMORY_FIXTURES, getMemoryFixture }

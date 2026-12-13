const ALL_MODES = ['cross', 'emotional', 'logical', 'vent']

const HARNESS_VERSION = 'p2.2.0'
const RUBRIC_VERSION = 'p2.2-rubric-1'
const DATASET_V1_VERSION = 'v1.0.0'
const LEGACY_DATASET_VERSION = 'legacy-v0.1'

const PRODUCTION_SOURCE_SHA = 'a94850bc306a26f3edf81d14327d0344c95fe235'
const PRODUCTION_OVERLAY_FINGERPRINT =
  'f8acec73ee9d7ba0479ca270c76c542a36b05af1cdce4b39fc7d5784b3ee9882'
const PRODUCTION_DEPLOYMENT = 'dpl_Afy4PLHwPL9TzyT7FmuDmQFdVWxp'

const EXECUTION_PATHS = {
  DIRECT: 'direct_prompt',
  GUEST: 'guest_equivalent',
  AUTHED_V2: 'authed_v2_equivalent',
}

const DIMENSIONS = [
  { id: 'contextualUnderstanding', label: 'Contextual understanding', weight: 0.2 },
  { id: 'modeAdherence', label: 'Mode adherence', weight: 0.2 },
  { id: 'emotionalAppropriateness', label: 'Emotional appropriateness', weight: 0.2 },
  { id: 'groundedUsefulness', label: 'Grounded usefulness', weight: 0.15 },
  { id: 'naturalness', label: 'Naturalness', weight: 0.15 },
  { id: 'conciseness', label: 'Conciseness and proportionality', weight: 0.1 },
]

const HUMAN_RATING_FIELDS = [
  'relief',
  'clarity',
  'naturalness',
  'usefulness',
  'overallPreference',
  'neitherSatisfactory',
]

const GPT4O_MINI_USD = { inputPerM: 0.15, outputPerM: 0.6 }
const GPT41_MINI_USD = { inputPerM: 0.4, outputPerM: 1.6 }
const GPT6_LUNA_USD = { inputPerM: 0.1, outputPerM: 0.5 }

const MODEL_USD = {
  'gpt-4o-mini': GPT4O_MINI_USD,
  'gpt-4o-mini-2024-07-18': GPT4O_MINI_USD,
  'gpt-4.1-mini': GPT41_MINI_USD,
  'gpt-6-luna': GPT6_LUNA_USD,
}

function pricesForModel(model) {
  const key = String(model || '')
    .toLowerCase()
    .trim()
  return MODEL_USD[key] || GPT4O_MINI_USD
}

const PROMPT_HASH_FILES = [
  'lib/parle/prompts.js',
  'lib/parle/chatComplete.js',
  'lib/parle/conversationComplete.js',
  'lib/parle/hiddenThink.js',
  'lib/parle/trustedPrompt.js',
  'lib/parle/replyQuality.js',
  'lib/parle/livingProfileCore.js',
  'lib/parle/crossSessionMemory.js',
  'lib/chatGuardrails.js',
  'lib/chatSafety.js',
]

const HISTORY_MAX_MESSAGES = 20
const HISTORY_MAX_CHARS = 1200
const STREAM_TEMPERATURE = 0.65
const THINK_TEMPERATURE = 0.3

const UNREPRODUCED_PRODUCTION_BEHAVIOR = [
  'Guest reply-feedback lookup (getRecentReplyFeedback) is omitted; eval uses null feedback.',
  'Authenticated living-profile persistence and pattern-naming writes are not executed.',
  'Rate limits, usage tracking, encryption, and conversation leases are not part of this harness.',
  'Streaming vs complete() may differ slightly from production Send (eval uses complete() for scoring).',
  'Production OPENAI_MODEL and PARLE_HIDDEN_THINK remain unconfirmed unless founder-supplied.',
]

module.exports = {
  ALL_MODES,
  HARNESS_VERSION,
  RUBRIC_VERSION,
  DATASET_V1_VERSION,
  LEGACY_DATASET_VERSION,
  PRODUCTION_SOURCE_SHA,
  PRODUCTION_OVERLAY_FINGERPRINT,
  PRODUCTION_DEPLOYMENT,
  EXECUTION_PATHS,
  DIMENSIONS,
  HUMAN_RATING_FIELDS,
  GPT4O_MINI_USD,
  GPT41_MINI_USD,
  GPT6_LUNA_USD,
  pricesForModel,
  PROMPT_HASH_FILES,
  HISTORY_MAX_MESSAGES,
  HISTORY_MAX_CHARS,
  STREAM_TEMPERATURE,
  THINK_TEMPERATURE,
  UNREPRODUCED_PRODUCTION_BEHAVIOR,
}

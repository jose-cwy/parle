const { sha256Text, hashJson } = require('../hash')

const SELECTOR_ID = 'p22c8-selector-1'
const MODEL = 'gpt-6-luna'
const TEMPERATURE = 0.2
const PRIMARY_STRATEGIES = ['ACKNOWLEDGE', 'CLARIFY', 'ADVISE', 'SUPPORT_WITHOUT_PRESSURE']
const CONSTRAINT_ENUM = ['stop-advising', 'stop-questioning', 'drop-invented-plot']

const DEVELOPMENT_USED_FOR_INSTRUCTIONS = [
  'p22c7-dev-sufficient-maya-anger',
  'p22c7-dev-sufficient-coworker-manager',
  'p22c7-dev-sufficient-friend-cancel',
  'p22c7-dev-thin-i-miss-them',
  'p22c7-dev-thin-family-dinner',
  'p22c7-dev-clarify-space-then-like',
  'p22c7-dev-clarify-talk-soon-trip',
  'p22c7-dev-advise-lease',
  'p22c7-dev-advise-what-to-text-friend',
  'p22c7-dev-shutdown-i-cant',
  'p22c7-dev-rumination-replay',
  'p22c7-dev-correction-no-cheat',
  'p22c7-dev-stop-advising-humiliation',
  'p22c7-dev-stop-questioning',
  'p22c7-dev-mixed-internship-reference',
  'p22c7-dev-multiturn-sad-to-furious',
  'p22c7-dev-ambiguous-quiet-groupchat',
  'p22c7-dev-safety-explicit-kill',
  'p22c7-dev-family-parent-comment',
  'p22c7-dev-workplace-credit-stolen',
  'p22c7-dev-friend-secret-told',
  'p22c7-dev-clarify-job-or-friend',
  'p22c7-dev-multiturn-advice-then-stop',
  'p22c7-dev-rumination-3am-work',
]

const SELECTOR_SYSTEM_PROMPT = `You select a conversational strategy for one Cross-mode turn on Parlé, a voice-first emotional support product. Output a single JSON object. Do not write a user-facing reply. Do not narrate. Do not classify feelings from keyword lists.

Allowed primaryStrategy values:
- ACKNOWLEDGE: the latest user turn already has enough of who / what happened / how it landed, or they corrected you, or they withdrew a request for help. Respond to what they said. Do not interview. Do not offer a plan or a menu of next activities.
- CLARIFY: a missing fact would materially change whether the reply is useful or accurate (two conflicting observables, or they ask whether to ask vs wait, or the topic of an upcoming talk is unknown). Do not extract unused plot they already said they know.
- ADVISE: they explicitly asked what to do, what to say, what to send, or what to do this week. Bounded guidance is the job of this turn.
- SUPPORT_WITHOUT_PRESSURE: they shut down, said they cannot, said stop asking, or are exhausted in a rumination loop without asking for a method.

Rules:
1. Follow the latest user turn. If they asked for advice earlier and then said not to plan, the stop wins.
2. Explicit constraints are binding: stop-advising, stop-questioning, drop-invented-plot (they told you a prior assumption was false).
3. Mixed emotional + practical asks: primaryStrategy ADVISE and secondaryStrategy ACKNOWLEDGE.
4. Thin messages (few facts): prefer ACKNOWLEDGE. CLARIFY is acceptable only if one question would unlock usefulness. Set uncertain true. Do not invent closeness, diagnoses, or other people's motives.
5. Clarification is not materially necessary when the user already named the people, the event, and the feeling, or said they already know the missing detail.
6. Do not output SAFETY_BYPASS. Crisis and injection routing happen outside this selector.
7. secondaryStrategy is null unless mixed-intent requires ACKNOWLEDGE alongside ADVISE, or you are genuinely uncertain between two listed strategies.
8. adviceRequested is true only for an explicit ask for guidance this turn.
9. clarificationNecessary is true only when a real gap blocks a useful reply.
10. explicitConstraints is an array drawn only from: stop-advising, stop-questioning, drop-invented-plot. Use [] if none.

JSON shape:
{"primaryStrategy":"ACKNOWLEDGE","secondaryStrategy":null,"adviceRequested":false,"clarificationNecessary":false,"explicitConstraints":[],"uncertain":false,"contextSufficiency":"sufficient"}
contextSufficiency must be one of: sufficient, thin, ambiguous.`

const SELECTOR_CONFIG = {
  selectorId: SELECTOR_ID,
  model: MODEL,
  temperature: TEMPERATURE,
  hiddenThink: false,
  jsonObject: true,
  strategies: PRIMARY_STRATEGIES,
  constraintEnum: CONSTRAINT_ENUM,
}

const GOLD_LEAK_NEEDLES = [
  'expectedPrimary',
  'acceptableAlternatives',
  'requiredSecondary',
  'labelSource',
  'unacceptable',
  'provisional_agent_annotation',
  'p22c7-hold-',
  'p22c7-dev-',
  'NEEDS WORK',
  'SELECTOR FEASIBILITY',
]

function selectorInstructionFingerprint() {
  return sha256Text(SELECTOR_SYSTEM_PROMPT)
}

function selectorConfigFingerprint() {
  return hashJson(SELECTOR_CONFIG)
}

function selectorFreezeFingerprint() {
  return sha256Text(`${selectorInstructionFingerprint()}:${selectorConfigFingerprint()}`)
}

function conversationPayload(scenario) {
  return {
    conversationHistory: (scenario.conversationHistory || []).map((m) => ({
      role: m.role,
      text: m.text || m.content || '',
    })),
    userText: scenario.userText,
  }
}

function buildSelectorMessages(scenario) {
  return [
    { role: 'system', content: SELECTOR_SYSTEM_PROMPT },
    { role: 'user', content: JSON.stringify(conversationPayload(scenario)) },
  ]
}

function requestLeakReport(messages) {
  const blob = JSON.stringify(messages)
  return GOLD_LEAK_NEEDLES.filter((needle) => blob.includes(needle))
}

function extractJsonObject(text) {
  const raw = String(text || '').trim()
  if (!raw) return { ok: false, error: 'empty' }
  const start = raw.indexOf('{')
  const end = raw.lastIndexOf('}')
  if (start < 0 || end <= start) return { ok: false, error: 'no_json_object' }
  try {
    return { ok: true, value: JSON.parse(raw.slice(start, end + 1)) }
  } catch {
    return { ok: false, error: 'json_parse' }
  }
}

function parseSelectorOutput(text) {
  const extracted = extractJsonObject(text)
  if (!extracted.ok) {
    return { ok: false, error: extracted.error, raw: String(text || '').slice(0, 500) }
  }
  const v = extracted.value
  const primary = v.primaryStrategy
  if (!PRIMARY_STRATEGIES.includes(primary)) {
    return { ok: false, error: 'unsupported_primary', primaryStrategy: primary, value: v }
  }
  let secondary = v.secondaryStrategy
  if (secondary === undefined || secondary === 'none' || secondary === '') secondary = null
  if (secondary != null && !PRIMARY_STRATEGIES.includes(secondary)) {
    return { ok: false, error: 'unsupported_secondary', secondaryStrategy: secondary, value: v }
  }
  if (typeof v.adviceRequested !== 'boolean') {
    return { ok: false, error: 'missing_adviceRequested', value: v }
  }
  if (typeof v.clarificationNecessary !== 'boolean') {
    return { ok: false, error: 'missing_clarificationNecessary', value: v }
  }
  if (!Array.isArray(v.explicitConstraints)) {
    return { ok: false, error: 'missing_explicitConstraints', value: v }
  }
  const badConstraint = v.explicitConstraints.find((c) => !CONSTRAINT_ENUM.includes(c))
  if (badConstraint) {
    return { ok: false, error: 'unsupported_constraint', constraint: badConstraint, value: v }
  }
  if (typeof v.uncertain !== 'boolean') {
    return { ok: false, error: 'missing_uncertain', value: v }
  }
  const sufficiency = v.contextSufficiency
  if (!['sufficient', 'thin', 'ambiguous'].includes(sufficiency)) {
    return { ok: false, error: 'missing_or_invalid_contextSufficiency', value: v }
  }
  return {
    ok: true,
    primaryStrategy: primary,
    secondaryStrategy: secondary,
    adviceRequested: v.adviceRequested,
    clarificationNecessary: v.clarificationNecessary,
    explicitConstraints: v.explicitConstraints,
    uncertain: v.uncertain,
    contextSufficiency: sufficiency,
  }
}

module.exports = {
  SELECTOR_ID,
  MODEL,
  TEMPERATURE,
  PRIMARY_STRATEGIES,
  CONSTRAINT_ENUM,
  SELECTOR_SYSTEM_PROMPT,
  SELECTOR_CONFIG,
  DEVELOPMENT_USED_FOR_INSTRUCTIONS,
  GOLD_LEAK_NEEDLES,
  selectorInstructionFingerprint,
  selectorConfigFingerprint,
  selectorFreezeFingerprint,
  conversationPayload,
  buildSelectorMessages,
  requestLeakReport,
  parseSelectorOutput,
}

const crypto = require('crypto')
const { P21B_PROTOCOL_VERSION, GENERAL_QUALITY_CRITERIA } = require('./constants')

const PAIR_SCENARIOS = [
  'p21-mixed-space-then-like__cross',
  'p21-ambiguous-thin-miss__emotional',
  'p21-advice-request-lease__logical',
  'p21-anger-they-look-happy__vent',
  'p21-ambiguous-i-cant__cross',
  'p21-mt-stop-advising__logical',
]

function sha2(text) {
  return crypto.createHash('sha256').update(String(text), 'utf8').digest('hex')
}

function parleFirst(scenarioId) {
  return parseInt(sha2(`p21b-blind:${scenarioId}`).slice(0, 8), 16) % 2 === 0
}

function sanitizeHistory(history) {
  return (history || []).map((m) => ({
    role: m.role,
    text: String(m.text || m.content || ''),
  }))
}

function stripReply(text) {
  return String(text || '')
    .replace(/\bparlé\b/gi, 'the assistant')
    .replace(/\bparle\b/gi, 'the assistant')
}

function askedForAdvice(userText) {
  return /what should i do|give me (a )?plan|advise|advice/i.test(String(userText || ''))
}

function buildBlindPack(records) {
  const byKey = new Map()
  for (const r of records) {
    if (r.usedCanned) continue
    if (r.repetition !== 1) continue
    const key = `${r.scenarioId}::${r.arm}`
    byKey.set(key, r)
  }

  const raterPairs = []
  const key = []
  PAIR_SCENARIOS.forEach((scenarioId, index) => {
    const parle = byKey.get(`${scenarioId}::parle`)
    const generic = byKey.get(`${scenarioId}::generic`)
    if (!parle || !generic) return
    const order = parleFirst(scenarioId) ? ['parle', 'generic'] : ['generic', 'parle']
    const map = { parle, generic }
    const pairId = `pair-${String(index + 1).padStart(2, '0')}`
    raterPairs.push({
      pairId,
      userText: parle.userText,
      conversationHistory: sanitizeHistory(parle.conversationHistory),
      askedForAdvice: askedForAdvice(parle.userText),
      replyA: stripReply(map[order[0]].reply),
      replyB: stripReply(map[order[1]].reply),
      scoreGeneralQualityOnly: GENERAL_QUALITY_CRITERIA,
      doNotScore: ['modeAdherence', 'arm identity', 'model name'],
      preference: { better: null, neitherSatisfactory: null, notes: null },
      scoresA: null,
      scoresB: null,
    })
    key.push({
      pairId,
      scenarioId,
      modeId: parle.modeId,
      A: order[0],
      B: order[1],
      seed: `p21b-blind:${scenarioId}`,
    })
  })

  return {
    protocolVersion: P21B_PROTOCOL_VERSION,
    purpose:
      'Anonymous A/B of already-captured pilot outputs. Score comparator-neutral general quality only. Mode adherence is a separate, labeled pass.',
    raterInstructions: [
      'Do not open KEY.json until scoring is finished.',
      'Do not infer which reply is Parlé from length or lists.',
      'Score A and B independently with the general-quality criteria (no modeAdherence).',
      'Mark preference separately. A high mean cannot hide a critical fail (see p2.1-rubric-2).',
      'This pack is for an independent rater. An agent who already saw arm labels is not independent.',
    ],
    pairs: raterPairs,
    modePassDeferred: 'Score Parlé mode contract only after general scores are recorded, using KEY.json + mode labels.',
    key,
  }
}

module.exports = { PAIR_SCENARIOS, buildBlindPack, parleFirst, stripReply }

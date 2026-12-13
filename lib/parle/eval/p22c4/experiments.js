const crypto = require('crypto')
const { CANDIDATE_MODE_PROMPTS, CANDIDATE_ID } = require('../p22c3/candidatePrompts')
const { candidateHash: hashP22c02 } = require('../p22c3/liveValidation')

const EARLY_NEEDLE =
  'Early: establish what happened; acknowledge what is already clear; ask a useful question only if an important gap remains.'

const EARLY_NEUTRAL = 'Early: acknowledge what is already clear from what they already said.'

const SUFFICIENCY_ADDENDUM = `INFORMATION SUFFICIENCY (this turn):
Treat a fact as necessary only if lacking it would change what you can honestly say, would block advice they explicitly asked for, or is required for safety. Do not ask in order to satisfy curiosity, to keep the conversation moving, or to collect unused plot. If they already gave enough for the meaning of this turn, respond to that meaning.`

const UNDERSTANDING_NEEDLE = 'Understanding: use facts they already gave. Stop asking for information they already provided.'

function sha12(text) {
  return crypto.createHash('sha256').update(String(text || '')).digest('hex').slice(0, 12)
}

function fingerprintMessages(messages) {
  const parts = (messages || []).map((m) => `${m.role}:${crypto.createHash('sha256').update(String(m.content || '')).digest('hex')}`)
  return {
    messageCount: (messages || []).length,
    systemCount: (messages || []).filter((m) => m.role === 'system').length,
    combined: crypto.createHash('sha256').update(parts.join('|')).digest('hex'),
    roleHashes: parts.map((p) => p.slice(0, 20)),
  }
}

function applyEvalSystemTransforms(messages, { neutralizeEarly = false, addSufficiency = false } = {}) {
  return (messages || []).map((m) => {
    if (m.role !== 'system') return m
    let content = String(m.content || '')
    if (!content.startsWith('SECURITY: You are parlé')) return m
    if (neutralizeEarly) {
      if (!content.includes(EARLY_NEEDLE)) {
        throw new Error('P2.2-C4: global early-establishment needle missing; cannot ablate.')
      }
      content = content.replace(EARLY_NEEDLE, EARLY_NEUTRAL)
    }
    if (addSufficiency) {
      if (!content.includes(UNDERSTANDING_NEEDLE)) {
        throw new Error('P2.2-C4: understanding needle missing; cannot add sufficiency rule.')
      }
      if (!content.includes('INFORMATION SUFFICIENCY (this turn)')) {
        content = content.replace(UNDERSTANDING_NEEDLE, `${UNDERSTANDING_NEEDLE}\n${SUFFICIENCY_ADDENDUM}`)
      }
    }
    return { ...m, content }
  })
}

function inspectComposition(messages) {
  const systems = (messages || []).filter((m) => m.role === 'system').map((m) => String(m.content || ''))
  const base = systems.find((c) => c.startsWith('SECURITY: You are parlé')) || ''
  const cross = systems.find((c) => c.startsWith('Active mode: Cross-Mode')) || ''
  const history = (messages || []).filter((m) => m.role === 'user' || m.role === 'assistant')
  return {
    fingerprint: fingerprintMessages(messages),
    systemCount: systems.length,
    systemOrder: systems.map((c) => {
      if (c.startsWith('SECURITY: You are parlé')) return 'BASE'
      if (c.startsWith('Active mode: Cross-Mode')) return 'CROSS'
      if (c.startsWith('Active mode: Emotional Support')) return 'EMOTIONAL'
      if (c.startsWith('Active mode: Logical')) return 'LOGICAL'
      if (c.startsWith('Active mode: Just Vent')) return 'VENT'
      if (c.includes('REPLY QUALITY')) return 'QUALITY'
      if (c.includes('PRIVATE THINK')) return 'THINK'
      if (c.includes('USER PREFERENCE')) return 'PREFERENCE'
      if (c.includes('PREVIOUS SESSION')) return 'CROSS_SESSION'
      if (c.includes('PRIVACY')) return 'MEMORY_OFF'
      return `OTHER:${sha12(c.slice(0, 40))}`
    }),
    flags: {
      hasEarlyEstablish: base.includes(EARLY_NEEDLE),
      hasEarlyNeutral: base.includes(EARLY_NEUTRAL),
      hasSufficiency: base.includes('INFORMATION SUFFICIENCY (this turn)'),
      exampleWhatHappenedWhen: /What happened when you told her\?/.test(cross),
      exampleMeaningOnly: /You put yourself out there and it did not go how you hoped/.test(cross),
      hasReconciledStep2: /do not ask merely to keep the conversation going/.test(cross),
      hasOneTurnShutdown: /ONE-TURN SHUTDOWN/.test(cross),
      hasCompleteStoryAddendum: /COMPLETE STORY \(this turn/.test(cross),
      hasThink: systems.some((c) => c.includes('PRIVATE THINK')),
      hasLiving: systems.some((c) => /PRIVATE ATTENTION/.test(c)),
      hasPreference: systems.some((c) => /USER PREFERENCE PROFILE/.test(c)),
    },
    historyTurns: history.length,
    lastUserPreview: String(history[history.length - 1]?.content || '').slice(0, 80),
  }
}

const EXPERIMENTS = {
  A: {
    id: 'A',
    name: 'p22c-0.2-reference',
    neutralizeEarly: false,
    addSufficiency: false,
    referenceCandidateId: CANDIDATE_ID,
  },
  B: {
    id: 'B',
    name: 'p22c-0.2-ablate-early-establish',
    neutralizeEarly: true,
    addSufficiency: false,
    referenceCandidateId: CANDIDATE_ID,
  },
  C: {
    id: 'C',
    name: 'p22c-0.2-ablate-early-plus-sufficiency',
    neutralizeEarly: true,
    addSufficiency: true,
    referenceCandidateId: CANDIDATE_ID,
  },
}

function diffsFor(exp) {
  const diffs = []
  if (exp.neutralizeEarly) {
    diffs.push({
      target: 'eval-only BASE overlay',
      from: EARLY_NEEDLE,
      to: EARLY_NEUTRAL,
    })
  }
  if (exp.addSufficiency) {
    diffs.push({
      target: 'eval-only BASE overlay after Understanding line',
      from: UNDERSTANDING_NEEDLE,
      to: `${UNDERSTANDING_NEEDLE}\n${SUFFICIENCY_ADDENDUM}`,
    })
  }
  if (!diffs.length) diffs.push({ target: 'none', from: null, to: 'unmodified p22c-0.2 assembled request' })
  return diffs
}

module.exports = {
  EARLY_NEEDLE,
  EARLY_NEUTRAL,
  SUFFICIENCY_ADDENDUM,
  EXPERIMENTS,
  CANDIDATE_MODE_PROMPTS,
  hashP22c02,
  applyEvalSystemTransforms,
  inspectComposition,
  fingerprintMessages,
  diffsFor,
}

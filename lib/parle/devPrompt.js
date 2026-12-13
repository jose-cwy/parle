const { sha256Text, hashPromptFiles } = require('./eval/hash')
const { applyCandidateModeOverlay } = require('./eval/p22a/candidatePrompts')
const {
  CANDIDATE_ID: P22A02_ID,
  CANDIDATE_MODE_PROMPTS: P22A02_MODE_PROMPTS,
} = require('./eval/p22a2/candidatePrompts')
const {
  CANDIDATE_ID: P22C04_ID,
  CANDIDATE_MODE_PROMPTS: P22C04_MODE_PROMPTS,
  candidateHash: hashP22c04,
} = require('./eval/p22c12/candidatePrompts')
const {
  CANDIDATE_ID,
  CANDIDATE_MODE_PROMPTS,
  candidateHash,
} = require('./eval/p22d2/candidatePrompts')
const { applyEvalSystemTransforms, EARLY_NEUTRAL } = require('./eval/p22c4/experiments')
const { buildChatCompletionMessages } = require('./chatComplete')
const { isProductionEnv } = require('./devRuntime')

const APPROVED_CANDIDATE_ID = 'p22c-0.5'
const APPROVED_CANDIDATE_SHA = 'bdbbe285ed4333e380a1c216438175dbe447f13c8dbe419a7d07e6034d22b4f2'
const PREVIOUS_DEVELOPMENT_ID = P22A02_ID
const PREVIOUS_DEVELOPMENT_SHA = '3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94'
const P22C04_DEVELOPMENT_ID = P22C04_ID
const P22C04_DEVELOPMENT_SHA = '02eb7a012c58cc4454616431da248a51bc02fa331cb30ef34256e1a17d2b5a63'
const PRODUCTION_PROMPT_SHA = 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6'

function previousDevelopmentPromptSha() {
  return sha256Text(`${PREVIOUS_DEVELOPMENT_ID}\n${P22A02_MODE_PROMPTS.cross}\n${P22A02_MODE_PROMPTS.emotional}`)
}

function p22c04DevelopmentPromptSha() {
  return hashP22c04()
}

function developmentPromptSha() {
  return candidateHash()
}

function productionPromptShaNow() {
  return hashPromptFiles(process.cwd()).combined
}

function selectedPromptBaseline(env = process.env) {
  if (isProductionEnv(env)) return 'production'
  if (String(env.VERCEL_ENV || '').toLowerCase() === 'production') return 'production'
  const pin = String(env.PARLE_PROMPT_BASELINE || '').trim()
  if (pin.toLowerCase() === 'production') return 'production'
  if (pin === PREVIOUS_DEVELOPMENT_ID || pin === 'p22a-0.2') return PREVIOUS_DEVELOPMENT_ID
  if (pin === P22C04_DEVELOPMENT_ID || pin === 'p22c-0.4') return P22C04_DEVELOPMENT_ID
  return APPROVED_CANDIDATE_ID
}

function shouldUsePromotedDevPrompt(env = process.env) {
  return selectedPromptBaseline(env) !== 'production'
}

function runtimePromptBaselineId(env = process.env) {
  return selectedPromptBaseline(env)
}

function hasCrossModeBlock(messages) {
  return (messages || []).some((m) => String(m.content || '').startsWith('Active mode: Cross-Mode'))
}

function applyCrossBase(messages, overlay) {
  const overlaid = applyCandidateModeOverlay(messages, overlay)
  if (!hasCrossModeBlock(overlaid)) return overlaid
  return applyEvalSystemTransforms(overlaid, {
    neutralizeEarly: true,
    addSufficiency: true,
  })
}

function applyPromotedP22c04(messages) {
  return applyCrossBase(messages, P22C04_MODE_PROMPTS)
}

function applyPromotedP22c05(messages) {
  return applyCrossBase(messages, CANDIDATE_MODE_PROMPTS)
}

function applyRuntimeDevPrompt(messages, env = process.env) {
  const baseline = selectedPromptBaseline(env)
  if (baseline === 'production') return messages
  if (baseline === PREVIOUS_DEVELOPMENT_ID) {
    return applyCandidateModeOverlay(messages, P22A02_MODE_PROMPTS)
  }
  if (baseline === P22C04_DEVELOPMENT_ID) {
    return applyPromotedP22c04(messages)
  }
  return applyPromotedP22c05(messages)
}

function buildRuntimeChatCompletionMessages(opts, env = process.env) {
  return applyRuntimeDevPrompt(buildChatCompletionMessages(opts), env)
}

function inspectRuntimeMessages(messages) {
  const joined = (messages || []).map((m) => String(m.content || '')).join('\n')
  const base =
    (messages || []).find((m) => String(m.content || '').startsWith('SECURITY: You are parlé')) || {}
  const baseText = String(base.content || '')
  return {
    hasOneTurnShutdown: joined.includes('ONE-TURN SHUTDOWN'),
    hasClosenessRule: joined.includes('do not invent that the bond was deep'),
    hasToldAround: joined.includes('WHEN SOMEONE ELSE SPOKE FIRST'),
    hasEmotionalToldAround: joined.includes('WHEN THE STORY WAS TOLD AROUND THEM'),
    hasSufficiency: baseText.includes('INFORMATION SUFFICIENCY (this turn)'),
    hasEarlyNeutral: baseText.includes(EARLY_NEUTRAL),
    hasEarlyEstablish: /Early: establish what happened/.test(baseText),
    hasLogicalMode: joined.includes('Active mode: Logical Advice'),
    hasVentMode: joined.includes('Active mode: Just Vent'),
    hasCrossMode: joined.includes('Active mode: Cross-Mode'),
    hasEmotionalMode: joined.includes('Active mode: Emotional Support'),
  }
}

function promptIdentityHeaders(env = process.env) {
  if (isProductionEnv(env)) return {}
  return { 'X-Parle-Prompt-Baseline': runtimePromptBaselineId(env) }
}

function isPromptIdentityProbe(req, env = process.env) {
  return String(req?.headers?.['x-parle-prompt-identity'] || '') === '1'
}

function overlayForBaseline(env = process.env) {
  const baseline = selectedPromptBaseline(env)
  if (baseline === PREVIOUS_DEVELOPMENT_ID) return P22A02_MODE_PROMPTS
  if (baseline === P22C04_DEVELOPMENT_ID) return P22C04_MODE_PROMPTS
  return CANDIDATE_MODE_PROMPTS
}

function fingerprintModeBlock(messages, prefix) {
  const block = (messages || []).find((m) => String(m.content || '').startsWith(prefix))
  if (!block) return null
  return sha256Text(String(block.content || '')).slice(0, 16)
}

function buildPromptIdentityPayload(messages, { modeId } = {}, env = process.env) {
  const inspect = inspectRuntimeMessages(messages)
  const overlay = overlayForBaseline(env)
  const expectedCross = overlay.cross ? sha256Text(overlay.cross).slice(0, 16) : null
  const expectedEmotional = overlay.emotional ? sha256Text(overlay.emotional).slice(0, 16) : null
  const crossFp = fingerprintModeBlock(messages, 'Active mode: Cross-Mode')
  const emotionalFp = fingerprintModeBlock(messages, 'Active mode: Emotional Support')
  const baseline = runtimePromptBaselineId(env)
  return {
    identity: true,
    modeId: modeId || null,
    baseline,
    candidateId: baseline === 'production' ? null : baseline,
    developmentPromptSha: developmentPromptSha(),
    previousDevelopmentId: PREVIOUS_DEVELOPMENT_ID,
    previousDevelopmentSha: previousDevelopmentPromptSha(),
    p22c04DevelopmentId: P22C04_DEVELOPMENT_ID,
    p22c04DevelopmentSha: p22c04DevelopmentPromptSha(),
    productionPromptSha: PRODUCTION_PROMPT_SHA,
    productionPromptShaNow: productionPromptShaNow(),
    productionFrozenMatch: productionPromptShaNow() === PRODUCTION_PROMPT_SHA,
    usingPromotedDevPrompt: shouldUsePromotedDevPrompt(env),
    inspection: inspect,
    fingerprints: {
      cross: crossFp,
      emotional: emotionalFp,
      expectedCrossWhenPromoted: expectedCross,
      expectedEmotionalWhenPromoted: expectedEmotional,
      crossMatchesCandidate: crossFp === expectedCross,
      emotionalMatchesCandidate: emotionalFp === expectedEmotional,
    },
  }
}

if (CANDIDATE_ID !== APPROVED_CANDIDATE_ID) {
  throw new Error('devPrompt approved id drifted from p22c-0.5 candidate file')
}
if (candidateHash() !== APPROVED_CANDIDATE_SHA) {
  throw new Error('p22c-0.5 development hash drifted from the evaluated SHA')
}
if (hashP22c04() !== P22C04_DEVELOPMENT_SHA) {
  throw new Error('p22c-0.4 rollback hash drifted')
}
if (previousDevelopmentPromptSha() !== PREVIOUS_DEVELOPMENT_SHA) {
  throw new Error('previous p22a-0.2 development hash drifted')
}

module.exports = {
  APPROVED_CANDIDATE_ID,
  APPROVED_CANDIDATE_SHA,
  PREVIOUS_DEVELOPMENT_ID,
  PREVIOUS_DEVELOPMENT_SHA,
  P22C04_DEVELOPMENT_ID,
  P22C04_DEVELOPMENT_SHA,
  PRODUCTION_PROMPT_SHA,
  developmentPromptSha,
  previousDevelopmentPromptSha,
  p22c04DevelopmentPromptSha,
  productionPromptShaNow,
  shouldUsePromotedDevPrompt,
  runtimePromptBaselineId,
  applyRuntimeDevPrompt,
  buildRuntimeChatCompletionMessages,
  inspectRuntimeMessages,
  promptIdentityHeaders,
  isPromptIdentityProbe,
  buildPromptIdentityPayload,
  CANDIDATE_MODE_PROMPTS,
  PREVIOUS_MODE_PROMPTS: P22A02_MODE_PROMPTS,
  P22C04_MODE_PROMPTS,
}

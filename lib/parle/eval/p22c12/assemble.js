const { STREAM_TEMPERATURE, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { applyEvalSystemTransforms, inspectComposition, EXPERIMENTS } = require('../p22c4/experiments')
const { CANDIDATE_MODE_PROMPTS: PARENT_OVERLAY, CANDIDATE_ID: PARENT_ID } = require('../p22c10/candidatePrompts')
const { CANDIDATE_MODE_PROMPTS, CANDIDATE_ID } = require('./candidatePrompts')

const GEN_TEMPERATURE = STREAM_TEMPERATURE

function overlayFor(arm) {
  if (arm === CANDIDATE_ID) return CANDIDATE_MODE_PROMPTS
  if (arm === PARENT_ID) return PARENT_OVERLAY
  throw new Error(`unknown arm ${arm}`)
}

async function assembleArm(cell, arm) {
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: overlayFor(arm),
  })
  if (assembled.messages && cell.modeId === 'cross') {
    assembled.messages = applyEvalSystemTransforms(assembled.messages, {
      neutralizeEarly: EXPERIMENTS.C.neutralizeEarly,
      addSufficiency: EXPERIMENTS.C.addSufficiency,
    })
  }
  assembled.composition = inspectComposition(assembled.messages || [])
  assembled.arm = arm
  return assembled
}

module.exports = { assembleArm, GEN_TEMPERATURE, overlayFor, PARENT_ID, CANDIDATE_ID }

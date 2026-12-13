const { STREAM_TEMPERATURE, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { applyEvalSystemTransforms, inspectComposition, EXPERIMENTS } = require('../p22c4/experiments')
const { CANDIDATE_MODE_PROMPTS: P22A02_OVERLAY } = require('../p22a2/candidatePrompts')
const { CANDIDATE_MODE_PROMPTS, CANDIDATE_ID, BASELINE_ID } = require('./candidatePrompts')

const GEN_TEMPERATURE = STREAM_TEMPERATURE

async function assembleArm(cell, arm) {
  const overlay = arm === CANDIDATE_ID ? CANDIDATE_MODE_PROMPTS : P22A02_OVERLAY
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: overlay,
  })
  if (assembled.messages && arm === CANDIDATE_ID && cell.modeId === 'cross') {
    assembled.messages = applyEvalSystemTransforms(assembled.messages, {
      neutralizeEarly: EXPERIMENTS.C.neutralizeEarly,
      addSufficiency: EXPERIMENTS.C.addSufficiency,
    })
  }
  assembled.composition = inspectComposition(assembled.messages || [])
  assembled.arm = arm
  assembled.baselineId = BASELINE_ID
  return assembled
}

module.exports = { assembleArm, GEN_TEMPERATURE }

const { STREAM_TEMPERATURE, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { applyEvalSystemTransforms, inspectComposition, EXPERIMENTS } = require('../p22c4/experiments')
const { CANDIDATE_MODE_PROMPTS: PARENT_OVERLAY } = require('../p22c12/candidatePrompts')
const { CANDIDATE_MODE_PROMPTS, CANDIDATE_ID, PARENT_ID } = require('./candidatePrompts')
const { MODE_PROMPTS } = require('../../prompts')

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

async function assembleProductionMode(modeId, userText = 'hello') {
  const assembled = await assembleCell(
    {
      scenarioId: `iso-${modeId}`,
      modeId,
      userText,
      userMessages: [userText],
      conversationHistory: [],
      applicable: true,
    },
    { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true, modePromptOverlay: overlayFor(CANDIDATE_ID) },
  )
  assembled.composition = inspectComposition(assembled.messages || [])
  return assembled
}

function productionModeText(modeId) {
  return MODE_PROMPTS[modeId]
}

module.exports = {
  assembleArm,
  assembleProductionMode,
  GEN_TEMPERATURE,
  overlayFor,
  PARENT_ID,
  CANDIDATE_ID,
  productionModeText,
}

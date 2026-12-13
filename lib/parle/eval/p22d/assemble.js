const { EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { applyRuntimeDevPrompt, inspectRuntimeMessages } = require('../../devPrompt')
const { inspectComposition } = require('../p22c4/experiments')

async function assembleRuntime(cell) {
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
  })
  if (assembled.messages) {
    assembled.messages = applyRuntimeDevPrompt(assembled.messages, { NODE_ENV: 'development' })
    assembled.composition = inspectComposition(assembled.messages)
    assembled.runtimeInspect = inspectRuntimeMessages(assembled.messages)
  }
  return assembled
}

module.exports = { assembleRuntime }

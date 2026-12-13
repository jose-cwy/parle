const { STREAM_TEMPERATURE, EXECUTION_PATHS } = require('../constants')
const { assembleCell } = require('../assemble')
const { CANDIDATE_MODE_PROMPTS } = require('../p22c3/candidatePrompts')
const { EXPERIMENTS, applyEvalSystemTransforms, inspectComposition } = require('../p22c4/experiments')
const { insertStrategySystemMessage } = require('../p22c5/strategySpec')
const { insertConstraintBlock } = require('./constraintRules')

const GEN_TEMPERATURE = STREAM_TEMPERATURE

async function assembleBase(cell) {
  const assembled = await assembleCell(cell, {
    path: EXECUTION_PATHS.AUTHED_V2,
    skipThink: true,
    modePromptOverlay: CANDIDATE_MODE_PROMPTS,
  })
  if (assembled.messages) {
    assembled.messages = applyEvalSystemTransforms(assembled.messages, {
      neutralizeEarly: EXPERIMENTS.C.neutralizeEarly,
      addSufficiency: EXPERIMENTS.C.addSufficiency,
    })
  }
  assembled.composition = inspectComposition(assembled.messages || [])
  return assembled
}

function applyArm(messages, { arm, detected, selectorParsed }) {
  let next = messages || []
  if (arm === 'B' || arm === 'C') {
    next = insertConstraintBlock(next, detected)
  }
  if (arm === 'C' && selectorParsed && selectorParsed.ok && !detected.hit) {
    next = insertStrategySystemMessage(next, {
      intent: 'selector',
      emotionIfSupported: null,
      contextSufficiency: selectorParsed.contextSufficiency,
      adviceRequested: selectorParsed.adviceRequested,
      clarificationNecessary: selectorParsed.clarificationNecessary,
      primaryStrategy: selectorParsed.primaryStrategy,
      also: selectorParsed.secondaryStrategy ? [selectorParsed.secondaryStrategy] : [],
      constraints: selectorParsed.explicitConstraints || [],
    })
  }
  return next
}

module.exports = { assembleBase, applyArm, GEN_TEMPERATURE }

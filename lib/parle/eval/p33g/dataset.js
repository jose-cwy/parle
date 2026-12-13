const { CASES: P33C_CASES, freezePayload: freezeP33cPayload } = require('../p33c/dataset')
const { HOLDOUTS, freezeHoldoutPayload } = require('./holdout')
const { P33C_OVERLAY } = require('./p33cOverlay')

function withOverlay(cell) {
  const overlay = P33C_OVERLAY[cell.id] || {}
  return {
    ...cell,
    source: 'p33c',
    rulesV1: cell.rules,
    rules: { ...cell.rules, ...overlay },
    useful: overlay.useful || [],
    keepInject: overlay.keepInject || [],
    supersededKeys: cell.supersededKeys || [],
  }
}

function allCases() {
  return [
    ...P33C_CASES.map(withOverlay),
    ...HOLDOUTS.map((cell) => ({ ...cell, source: 'p33g-holdout' })),
  ]
}

function freezeEvalPayload() {
  return {
    p33c: freezeP33cPayload(),
    holdout: freezeHoldoutPayload(),
    overlay: P33C_OVERLAY,
  }
}

function usefulDenominator(cases = allCases()) {
  let n = 0
  for (const cell of cases) {
    n += (cell.useful || []).length
  }
  return n
}

module.exports = {
  allCases,
  freezeEvalPayload,
  usefulDenominator,
}

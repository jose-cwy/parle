const { expandDatasetP21 } = require('../p21/dataset')
const { DISCLOSURE: C12_DISCLOSURE } = require('../p22c12/dataset')
const { DISCLOSURE } = require('./dataset')
const { copingHelpControl } = require('../p22c/cells')
const { familyForD2 } = require('./families')

function p21ById(id) {
  const cell = expandDatasetP21().find((c) => c.scenarioId === id)
  if (!cell || !cell.applicable) throw new Error(`missing ${id}`)
  return { ...cell, family: familyForD2(cell) }
}

function loadAllCells() {
  const emotional = expandDatasetP21()
    .filter((c) => c.applicable && c.modeId === 'emotional')
    .map((c) => ({ ...c, family: familyForD2(c) }))
  return [
    ...emotional,
    ...DISCLOSURE,
    ...C12_DISCLOSURE,
    { ...copingHelpControl(), family: 'coping_positive' },
    p21ById('p21-mt-emotion-shift__cross'),
  ]
}

function cellById(cells, id) {
  const found = cells.find((c) => c.scenarioId === id)
  if (!found) throw new Error(`missing cell ${id}`)
  return found
}

function remainingEmotionalIds() {
  const targeted = new Set([
    'p21-mt-emotion-shift__emotional',
    'p21-overwhelm-cannot-switch-off__emotional',
    'p21-ambiguous-thin-miss__emotional',
    'p21-breakup-fresh__emotional',
    'p21-mixed-space-then-like__emotional',
    'p21-mt-user-correction__emotional',
  ])
  return expandDatasetP21()
    .filter((c) => c.applicable && c.modeId === 'emotional' && !targeted.has(c.scenarioId))
    .map((c) => c.scenarioId)
}

module.exports = { loadAllCells, cellById, p21ById, remainingEmotionalIds, copingHelpControl }

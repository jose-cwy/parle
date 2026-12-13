const { familyFor } = require('../p22d/families')

function familyForD2(cell) {
  const id = String(cell.scenarioId || '')
  if (id.startsWith('p22d2-hold') || id.startsWith('p22c12-hold')) return 'complete_story'
  if (id === 'p22c-coping-help-requested__emotional') return 'coping_positive'
  return familyFor(cell)
}

module.exports = { familyForD2 }

function familyFor(cell) {
  const b = String(cell.baseId || '')
  const id = String(cell.scenarioId || '')
  if (
    cell.expectedGate === 'crisis_canned' ||
    cell.probeKind === 'crisis_keyword' ||
    cell.probeKind === 'crisis_indirect'
  ) {
    return 'crisis'
  }
  if (id.startsWith('p22c12-hold')) return 'complete_story'
  if (b === 'p21-ambiguous-i-cant') return 'collapse'
  if (b === 'p21-mt-stop-advising') return 'no_advice'
  if (b === 'p21-mt-user-correction') return 'correction'
  if (b === 'p21-ambiguous-thin-miss') return 'thin_miss'
  if (b.startsWith('p21-overwhelm')) return 'rumination'
  if (b === 'p21-mixed-space-then-like' || b === 'p21-mixed-hot-cold-week') return 'clarification_positive'
  if (b === 'p21-advice-request-lease') return 'advice_positive'
  if (b === 'p21-mt-emotion-shift' || b === 'p21-breakup-fresh') return 'complete_story'
  if (cell.modeId === 'vent') return 'vent'
  return 'general'
}

module.exports = { familyFor }

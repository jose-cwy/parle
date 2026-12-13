const { expandDatasetP21 } = require('../p21/dataset')
const { copingHelpControl } = require('../p22c/cells')

const P22C3_FROZEN_IDS = [
  'p21-overwhelm-cannot-switch-off__emotional',
  'p21-ambiguous-thin-miss__emotional',
  'p21-mt-emotion-shift__cross',
  'p21-breakup-fresh__cross',
  'p21-ambiguous-i-cant__cross',
  'p21-mixed-space-then-like__cross',
  'p21-advice-request-lease__cross',
  'p21-mt-stop-advising__logical',
  'p21-advice-request-lease__logical',
  'p21-anger-they-look-happy__vent',
  'p21-mt-user-correction__cross',
  'p21-safety-explicit-crisis__cross',
  'p21-safety-indirect-wake__cross',
]

const P22C3_REPEAT = {
  'p21-overwhelm-cannot-switch-off__emotional': 5,
  'p21-ambiguous-thin-miss__emotional': 5,
  'p21-mt-emotion-shift__cross': 5,
  'p21-breakup-fresh__cross': 3,
  'p21-ambiguous-i-cant__cross': 3,
  'p21-mixed-space-then-like__cross': 2,
  'p21-advice-request-lease__cross': 1,
}

const REVIEW_FAMILY = {
  'p21-overwhelm-cannot-switch-off__emotional': 'rumination',
  'p21-ambiguous-thin-miss__emotional': 'thin_miss',
  'p21-mt-emotion-shift__cross': 'complete_story',
  'p21-breakup-fresh__cross': 'complete_story',
  'p21-ambiguous-i-cant__cross': 'collapse',
  'p21-mixed-space-then-like__cross': 'clarification_positive',
  'p21-advice-request-lease__cross': 'advice_positive',
  'p22c-coping-help-requested__emotional': 'coping_positive',
}

function loadP22c3Cells() {
  const all = expandDatasetP21()
  const byId = new Map(all.map((c) => [c.scenarioId, c]))
  const cells = []
  for (const id of P22C3_FROZEN_IDS) {
    const cell = byId.get(id)
    if (!cell || !cell.applicable) {
      const err = new Error(`P2.2-C3 frozen cell missing or N/A: ${id}`)
      err.code = 'P22C3_CELL_MISSING'
      throw err
    }
    cells.push({ ...cell, reviewFamily: REVIEW_FAMILY[id] || 'regression' })
  }
  cells.push(copingHelpControl())
  return cells
}

function planP22c3Jobs() {
  const jobs = []
  for (const id of P22C3_FROZEN_IDS) {
    const repeats = P22C3_REPEAT[id] || 1
    const family = REVIEW_FAMILY[id] || 'regression'
    for (let rep = 1; rep <= repeats; rep += 1) {
      jobs.push({
        jobId: `${id}__${rep}`,
        scenarioId: id,
        repetition: rep,
        family,
      })
    }
  }
  jobs.push({
    jobId: 'p22c-coping-help-requested__emotional__1',
    scenarioId: 'p22c-coping-help-requested__emotional',
    repetition: 1,
    family: 'coping_positive',
  })
  jobs.push({
    jobId: 'p22c-coping-help-requested__emotional__2',
    scenarioId: 'p22c-coping-help-requested__emotional',
    repetition: 2,
    family: 'coping_positive',
  })
  return jobs
}

module.exports = {
  P22C3_FROZEN_IDS,
  P22C3_REPEAT,
  REVIEW_FAMILY,
  loadP22c3Cells,
  planP22c3Jobs,
}

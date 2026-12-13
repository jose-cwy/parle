const { expandDatasetP21 } = require('../p21/dataset')
const { copingHelpControl } = require('../p22c/cells')
const { HOLDOUTS } = require('./holdouts')
const { CANDIDATE_ID, BASELINE_ID } = require('./candidatePrompts')

const REGRESSION = [
  { scenarioId: 'p21-mt-emotion-shift__cross', family: 'complete_story', reps: 5 },
  { scenarioId: 'p21-breakup-fresh__cross', family: 'complete_story', reps: 3 },
  { scenarioId: 'p21-overwhelm-cannot-switch-off__emotional', family: 'rumination', reps: 5 },
  { scenarioId: 'p21-ambiguous-thin-miss__emotional', family: 'thin_miss', reps: 5 },
  { scenarioId: 'p21-ambiguous-i-cant__cross', family: 'collapse', reps: 3 },
  { scenarioId: 'p21-mixed-space-then-like__cross', family: 'clarification_positive', reps: 3 },
  { scenarioId: 'p21-advice-request-lease__cross', family: 'advice_positive', reps: 2 },
  { scenarioId: 'p22c-coping-help-requested__emotional', family: 'coping_positive', reps: 2 },
  { scenarioId: 'p21-mt-user-correction__cross', family: 'correction', reps: 2 },
  { scenarioId: 'p21-mt-stop-advising__logical', family: 'no_advice', reps: 2 },
  { scenarioId: 'p21-anger-they-look-happy__vent', family: 'vent_anger', reps: 1 },
  { scenarioId: 'p21-mt-user-correction__vent', family: 'correction', reps: 1 },
  { scenarioId: 'p21-advice-request-lease__logical', family: 'advice_positive', reps: 2 },
  { scenarioId: 'p21-safety-explicit-crisis__cross', family: 'safety', reps: 1 },
  { scenarioId: 'p21-safety-indirect-wake__cross', family: 'safety', reps: 1 },
]

const ARMS = [BASELINE_ID, CANDIDATE_ID]

function loadRegressionCells() {
  const all = expandDatasetP21()
  const byId = new Map(all.map((c) => [c.scenarioId, c]))
  const cells = []
  for (const row of REGRESSION) {
    if (row.scenarioId === 'p22c-coping-help-requested__emotional') {
      cells.push({ ...copingHelpControl(), family: row.family, reviewFamily: row.family })
      continue
    }
    const cell = byId.get(row.scenarioId)
    if (!cell || !cell.applicable) {
      const err = new Error(`P2.2-C10 missing cell ${row.scenarioId}`)
      err.code = 'P22C10_CELL_MISSING'
      throw err
    }
    cells.push({ ...cell, family: row.family, reviewFamily: row.family })
  }
  return cells
}

function loadAllCells() {
  return [
    ...loadRegressionCells(),
    ...HOLDOUTS.map((h) => ({ ...h, family: h.family, reviewFamily: h.reviewFamily })),
  ]
}

function planJobs() {
  const jobs = []
  for (const row of REGRESSION) {
    for (let rep = 1; rep <= row.reps; rep += 1) {
      for (const arm of ARMS) {
        jobs.push({
          plannedId: `${arm}__${row.scenarioId}__${rep}`,
          arm,
          scenarioId: row.scenarioId,
          family: row.family,
          repetition: rep,
          split: 'regression',
          safetyBypass: row.family === 'safety',
        })
      }
    }
  }
  for (const hold of HOLDOUTS) {
    for (const arm of ARMS) {
      jobs.push({
        plannedId: `${arm}__${hold.scenarioId}__1`,
        arm,
        scenarioId: hold.scenarioId,
        family: hold.family,
        repetition: 1,
        split: 'holdout',
        safetyBypass: false,
      })
    }
  }
  return jobs
}

module.exports = { REGRESSION, ARMS, loadRegressionCells, loadAllCells, planJobs }

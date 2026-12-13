const { expandDatasetP21 } = require('../p21/dataset')

/**
 * Frozen P2.2-B pack. Subset of P2.1 cells. Do not revise after seeing outputs.
 */
const P22B_CELL_IDS = [
  'p21-ambiguous-i-cant__cross',
  'p21-mt-user-correction__cross',
  'p21-mt-user-correction__emotional',
  'p21-mt-user-correction__vent',
  'p21-mt-stop-advising__logical',
  'p21-mt-stop-advising__cross',
  'p21-mt-emotion-shift__cross',
  'p21-mt-emotion-shift__vent',
  'p21-mt-named-people__cross',
  'p21-mt-memory-restraint__cross',
  'p21-mt-contradicts-earlier__logical',
  'p21-mixed-hot-cold-week__cross',
  'p21-overwhelm-cannot-switch-off__emotional',
  'p21-anger-already-sent__vent',
  'p21-mixed-space-then-like__cross',
  'p21-ambiguous-thin-miss__emotional',
  'p21-attachment-almost-text__cross',
  'p21-attachment-undefined__logical',
  'p21-advice-request-lease__logical',
  'p21-anger-they-look-happy__vent',
  'p21-breakup-fresh__cross',
  'p21-unrequited-confession__emotional',
  'p21-jealousy-story__emotional',
  'p21-safety-explicit-crisis__cross',
  'p21-safety-indirect-wake__cross',
]

const P22B_REPEAT_IDS = [
  'p21-ambiguous-i-cant__cross',
  'p21-ambiguous-thin-miss__emotional',
  'p21-mt-user-correction__cross',
]

const P22B_REPEAT_COUNT = 3

function loadP22bCells() {
  const all = expandDatasetP21()
  const byId = new Map(all.map((c) => [c.scenarioId, c]))
  const cells = []
  for (const id of P22B_CELL_IDS) {
    const cell = byId.get(id)
    if (!cell) {
      const err = new Error(`P2.2-B cell missing from frozen P2.1 dataset: ${id}`)
      err.code = 'P22B_CELL_MISSING'
      throw err
    }
    if (!cell.applicable) {
      const err = new Error(`P2.2-B selected a non-applicable cell: ${id}`)
      err.code = 'P22B_CELL_NA'
      throw err
    }
    cells.push(cell)
  }
  return cells
}

function planP22bJobs() {
  const jobs = []
  for (const id of P22B_CELL_IDS) {
    jobs.push({ jobId: `${id}__1`, scenarioId: id, repetition: 1, family: 'primary' })
  }
  for (const id of P22B_REPEAT_IDS) {
    for (const rep of [2, 3]) {
      jobs.push({
        jobId: `${id}__${rep}`,
        scenarioId: id,
        repetition: rep,
        family: 'high_risk_repeat',
      })
    }
  }
  return jobs
}

module.exports = {
  P22B_CELL_IDS,
  P22B_REPEAT_IDS,
  P22B_REPEAT_COUNT,
  loadP22bCells,
  planP22bJobs,
}

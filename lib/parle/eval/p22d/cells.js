const { expandDatasetP21 } = require('../p21/dataset')
const { DISCLOSURE } = require('../p22c12/dataset')

function loadAllCells() {
  const p21 = expandDatasetP21()
  return [...p21, ...DISCLOSURE]
}

function cellById(cells, id) {
  const found = cells.find((c) => c.scenarioId === id)
  if (!found) throw new Error(`missing cell ${id}`)
  return found
}

module.exports = { loadAllCells, cellById }

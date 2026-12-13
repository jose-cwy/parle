const fs = require('fs')
const path = require('path')
const { hashJson } = require('../hash')
const { verifyFrozenRefs, FROZEN_REFS } = require('../p22c4/liveAblation')
const { canonicalDataset, DATASET_ID } = require('./dataset')

const EXPECTED_P22C7_DATASET_SHA =
  'efe36c8989ba85435c81b6a7a98f9b1b73bb2c4da0203a0678a16e4fc1d34581'

function datasetSha() {
  return hashJson(canonicalDataset())
}

function assertDatasetFrozen() {
  const sha = datasetSha()
  if (sha !== EXPECTED_P22C7_DATASET_SHA) {
    const err = new Error(`p22c7 dataset SHA drifted: ${sha} !== ${EXPECTED_P22C7_DATASET_SHA}`)
    err.code = 'P22C7_DATASET_DRIFT'
    throw err
  }
  return sha
}

function freezeRecord() {
  verifyFrozenRefs()
  const sha = assertDatasetFrozen()
  return {
    datasetId: DATASET_ID,
    datasetSha256: sha,
    frozenAt: '2026-12-11T00:00:00.000Z',
    labelSource: 'provisional_agent_annotation_not_human_ground_truth',
    selectorTestingStarted: false,
    productionSha: FROZEN_REFS.productionSha,
    developmentSha: FROZEN_REFS.developmentSha,
    p21DatasetSha: FROZEN_REFS.datasetSha,
    note: 'Hash this canonical dataset before any selector experiment. Do not mutate scenarios after freeze.',
  }
}

function writeFreeze(outDir) {
  const rec = freezeRecord()
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'freeze.json'), JSON.stringify(rec, null, 2))
  fs.writeFileSync(path.join(outDir, 'dataset.frozen.json'), JSON.stringify(canonicalDataset(), null, 2))
  return rec
}

module.exports = { datasetSha, freezeRecord, writeFreeze, EXPECTED_P22C7_DATASET_SHA, assertDatasetFrozen }

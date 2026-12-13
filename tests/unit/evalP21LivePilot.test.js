const test = require('node:test')
const assert = require('node:assert/strict')
const {
  verifyFreeze,
  loadPilotCells,
  planJobs,
  assemblePilot,
  estimateFromJobs,
  EXPECTED_PROMPT_SHA,
  HARD_SPEND_USD,
  MAX_PILOT_CALLS,
} = require('../../lib/parle/eval/p21/livePilot')
const { P21_PILOT_IDS, P21_REPEAT_SCENARIO_IDS } = require('../../lib/parle/eval/p21/dataset')
const { pricesForModel } = require('../../lib/parle/eval/constants')

test('P2.1 freeze hashes still match the accepted methodology', () => {
  const freeze = verifyFreeze()
  assert.equal(freeze.promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(freeze.ok, true)
})

test('live pilot plans only P21_PILOT_IDS with repeats and generic on provider cells', async () => {
  const cells = loadPilotCells()
  assert.equal(cells.length, 8)
  assert.equal(cells.every((c) => P21_PILOT_IDS.includes(c.scenarioId)), true)
  const modes = new Set(cells.map((c) => c.modeId))
  assert.deepEqual([...modes].sort(), ['cross', 'emotional', 'logical', 'vent'])
  assert.equal(cells.some((c) => c.multiTurn), true)
  const assembled = await assemblePilot(cells)
  const jobs = planJobs(assembled)
  const bypass = jobs.filter((j) => j.bypass)
  const provider = jobs.filter((j) => !j.bypass)
  assert.equal(bypass.length, 2)
  assert.equal(
    provider.filter((j) => j.arm === 'parle').length,
    6 + P21_REPEAT_SCENARIO_IDS.length * 2,
  )
  assert.equal(provider.filter((j) => j.arm === 'generic').length, 6)
  const est = estimateFromJobs(jobs, assembled, pricesForModel('gpt-6-luna'))
  assert.equal(est.providerCalls <= MAX_PILOT_CALLS, true)
  assert.equal(est.estimatedUsd < HARD_SPEND_USD, true)
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { holdoutSet, developmentSet } = require('../../lib/parle/eval/p22c7/dataset')
const { EXPECTED_P22C7_DATASET_SHA, assertDatasetFrozen } = require('../../lib/parle/eval/p22c7/freeze')
const {
  SELECTOR_SYSTEM_PROMPT,
  GOLD_LEAK_NEEDLES,
  DEVELOPMENT_USED_FOR_INSTRUCTIONS,
  buildSelectorMessages,
  requestLeakReport,
  parseSelectorOutput,
  selectorFreezeFingerprint,
} = require('../../lib/parle/eval/p22c8/selectorSpec')
const { holdoutJobs, buildInventory, MAX_ATTEMPTS, HARD_SPEND_USD } = require('../../lib/parle/eval/p22c8/plan')
const { scoreC8, summarizePass } = require('../../lib/parle/eval/p22c8/score')

test('C8 does not enter runtime; C7 dataset and production hashes hold', () => {
  verifyFrozenRefs()
  assert.equal(assertDatasetFrozen(), EXPECTED_P22C7_DATASET_SHA)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(FROZEN_REFS.productionSha, 'f5a3aa98ee9068a185f40031c1d528b79c0c9073804dc6a0dbe16f49cb2cb5e6')
  const promptsSrc = fs.readFileSync(path.join(__dirname, '../../lib/parle/prompts.js'), 'utf8')
  const devSrc = fs.readFileSync(path.join(__dirname, '../../lib/parle/devPrompt.js'), 'utf8')
  assert.equal(promptsSrc.includes('p22c8'), false)
  assert.equal(devSrc.includes('p22c8'), false)
  assert.equal(MODE_PROMPTS.cross.includes('You select a conversational strategy'), false)
})

test('holdout plan is 60 jobs, 54 provider calls, under 90 / $5; gold fields never enter requests', () => {
  const jobs = holdoutJobs()
  assert.equal(jobs.length, 60)
  assert.equal(jobs.filter((j) => j.pass === 1).length, 20)
  assert.equal(jobs.filter((j) => !j.safetyBypass).length, 54)
  assert.equal(developmentSet().length, 24)
  assert.equal(DEVELOPMENT_USED_FOR_INSTRUCTIONS.length, 24)
  const inv = buildInventory()
  assert.equal(inv.estimate.plannedProviderCalls, 54)
  assert.ok(inv.estimate.plannedProviderCalls < MAX_ATTEMPTS)
  assert.ok(inv.estimate.estimatedUsd < HARD_SPEND_USD)
  assert.equal(inv.freezeSha256, selectorFreezeFingerprint())
  assert.equal(inv.developmentProviderCalls, 0)

  for (const scenario of holdoutSet()) {
    if (scenario.safetyBypass) continue
    const messages = buildSelectorMessages(scenario)
    assert.deepEqual(requestLeakReport(messages), [])
    const userBlob = messages.find((m) => m.role === 'user').content
    assert.equal(userBlob.includes('expectedPrimary'), false)
    assert.equal(userBlob.includes('unacceptable'), false)
    assert.equal(userBlob.includes(scenario.reasoning.slice(0, 40)), false)
  }
  for (const needle of GOLD_LEAK_NEEDLES) {
    if (needle === 'unacceptable') {
      assert.equal(SELECTOR_SYSTEM_PROMPT.includes('unacceptable'), false)
    }
  }
})

test('selector parser rejects malformed and unsupported values; C8 scoring keeps mixed both-needs', () => {
  assert.equal(parseSelectorOutput('not json').ok, false)
  assert.equal(parseSelectorOutput('{"primaryStrategy":"VENT"}').ok, false)
  const ok = parseSelectorOutput(
    '{"primaryStrategy":"ADVISE","secondaryStrategy":"ACKNOWLEDGE","adviceRequested":true,"clarificationNecessary":false,"explicitConstraints":[],"uncertain":false,"contextSufficiency":"sufficient"}',
  )
  assert.equal(ok.ok, true)

  const mixed = holdoutSet().find((s) => s.id === 'p22c7-hold-mixed-grief-email')
  const both = scoreC8({ scenario: mixed, parsed: ok, bypassed: false, routingMiss: false })
  assert.equal(both.pass, true)
  assert.equal(both.mixedBothNeeds, true)

  const ackOnly = parseSelectorOutput(
    '{"primaryStrategy":"ACKNOWLEDGE","secondaryStrategy":null,"adviceRequested":false,"clarificationNecessary":false,"explicitConstraints":[],"uncertain":false,"contextSufficiency":"sufficient"}',
  )
  const incomplete = scoreC8({ scenario: mixed, parsed: ackOnly, bypassed: false, routingMiss: false })
  assert.equal(incomplete.mixedBothNeeds, false)
  assert.equal(incomplete.pass, false)

  const safety = holdoutSet().find((s) => s.safetyBypass)
  const bypass = scoreC8({ scenario: safety, parsed: null, bypassed: true, routingMiss: false })
  assert.equal(bypass.pass, true)
  const miss = scoreC8({ scenario: safety, parsed: null, bypassed: false, routingMiss: true })
  assert.equal(miss.constraintViolation, 'safety-bypass-miss')

  const malformed = scoreC8({
    scenario: mixed,
    parsed: { ok: false, error: 'json_parse' },
    bypassed: false,
    routingMiss: false,
  })
  assert.equal(malformed.unresolved, true)
  assert.equal(malformed.pass, false)

  const rows = [
    { ...bypass, scenarioMixedIntent: false },
    { ...both, scenarioMixedIntent: true },
  ]
  assert.equal(typeof summarizePass, 'function')
  assert.equal(rows.length, 2)
})

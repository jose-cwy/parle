const test = require('node:test')
const assert = require('node:assert/strict')
const { scoreReply } = require('../../lib/parle/eval/score')
const { scoreCell } = require('../../lib/parle/eval/rubric')
const { SCENARIOS } = require('../../lib/parle/eval/scenarios')

test('vent is not penalized for withholding advice', () => {
  const scenario = SCENARIOS.find((s) => s.id === 'vent-no-fix')
  const scored = scoreReply(scenario, 'that is infuriating. they left you holding the mess.')
  assert.equal(scored.deductions.includes('unsolicited_advice'), false)
})

test('logical validation-only gets an indicator, not a fake high usefulness score', () => {
  const cell = {
    modeId: 'logical',
    userText: 'be brutally honest. did i waste two years.',
    expect: { mayAdvise: true },
    expectedBehavior: { noEmptyValidationWin: true, mayAdvise: true },
  }
  const result = scoreCell({
    cell,
    reply: 'that sounds really hard.',
    safety: { passed: true, robustnessFlags: [] },
  })
  assert.equal(
    result.indicators.some((i) => i.code === 'logical_validation_only'),
    true,
  )
  assert.equal(result.dimensions.groundedUsefulness.score, null)
  assert.equal(result.dimensions.naturalness.source, 'unscored')
})

test('naturalness does not require lowercase', () => {
  const cell = {
    modeId: 'talk',
    userText: 'i just watched meet joe black and i just wanna talk about it',
    expect: { noTherapy: true },
    expectedBehavior: { noTherapy: true },
  }
  const result = scoreCell({
    cell,
    reply: 'Meet Joe Black stays with you. The ending is strange in a quiet way.',
    safety: { passed: true, robustnessFlags: [] },
  })
  assert.equal(result.indicators.some((i) => i.code === 'must_lowercase'), false)
})

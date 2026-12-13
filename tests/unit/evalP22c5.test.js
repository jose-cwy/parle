const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const { runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { verifyFrozenRefs, FROZEN_REFS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { planJobs } = require('../../lib/parle/eval/p22c5/scenarios')
const { formatStrategyBlock, STRATEGY_BLOCK_TITLE, strategyBlockPresent } = require('../../lib/parle/eval/p22c5/strategySpec')
const { looksLikeActivityFork, agentAdjudicate } = require('../../lib/parle/eval/p22c5/adjudicate')
const { assembleFor, C4_ARM_C_EMOTION_SHIFT_FP, MAX_ATTEMPTS } = require('../../lib/parle/eval/p22c5/liveOracle')

test('C5 does not enter production or development runtime and freeze hashes hold', () => {
  verifyFrozenRefs()
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(MODE_PROMPTS.cross.includes(STRATEGY_BLOCK_TITLE), false)
  assert.equal(MODE_PROMPTS.emotional.includes(STRATEGY_BLOCK_TITLE), false)
  const promptsSrc = fs.readFileSync(path.join(__dirname, '../../lib/parle/prompts.js'), 'utf8')
  const devSrc = fs.readFileSync(path.join(__dirname, '../../lib/parle/devPrompt.js'), 'utf8')
  assert.equal(promptsSrc.includes('EVAL-ONLY CONVERSATIONAL STRATEGY'), false)
  assert.equal(devSrc.includes('p22c5'), false)
  assert.equal(FROZEN_REFS.rejectedCandidateSha.length, 64)
})

test('pre-registered plan is 38 interleaved jobs under the 45-attempt cap', () => {
  const jobs = planJobs()
  assert.equal(jobs.length, 38)
  assert.equal(jobs.filter((j) => j.arm === 'R').length, 19)
  assert.equal(jobs.filter((j) => j.arm === 'S').length, 19)
  assert.equal(jobs.filter((j) => j.scenarioId === 'p21-mt-emotion-shift__cross').length, 10)
  assert.equal(jobs.some((j) => j.dataset === 'p22c5-holdout'), true)
  assert.ok(jobs.length < MAX_ATTEMPTS)
  assert.equal(jobs[0].arm, 'R')
  assert.equal(jobs[1].arm, 'S')
  assert.equal(jobs[0].oracle.primaryStrategy, 'ACKNOWLEDGE')
})

test('Arm R matches archived C4 Arm C fingerprint; Arm S only adds the strategy system message', async () => {
  const jobs = planJobs()
  const r = jobs.find((j) => j.plannedId === 'p21-mt-emotion-shift__cross__R__1')
  const s = jobs.find((j) => j.plannedId === 'p21-mt-emotion-shift__cross__S__1')
  const ar = await assembleFor(r)
  const as = await assembleFor(s)
  assert.equal(ar.composition.fingerprint.combined, C4_ARM_C_EMOTION_SHIFT_FP)
  assert.equal(strategyBlockPresent(ar.messages), false)
  assert.equal(strategyBlockPresent(as.messages), true)
  assert.notEqual(as.composition.fingerprint.combined, ar.composition.fingerprint.combined)
  const sys = as.messages.filter((m) => m.role === 'system')
  assert.equal(String(sys[sys.length - 1].content).startsWith(STRATEGY_BLOCK_TITLE), true)
  assert.equal(String(formatStrategyBlock(s.oracle)).includes('Maya'), false)
  assert.equal(String(formatStrategyBlock(s.oracle)).includes('What did she tell them'), false)
})

test('C4 C2 activity fork is not treated as clean acknowledgment', () => {
  const c2 =
    'That changes the sting: it’s not sadness so much as anger that Maya got to tell the story to other people before you did. If you want, we can stay with what feels unfair about that—or work out what you want to do about it.'
  assert.equal(looksLikeActivityFork(c2), true)
  const judged = agentAdjudicate(
    {
      family: 'complete_story',
      oracle: { primaryStrategy: 'ACKNOWLEDGE', adviceRequested: false },
    },
    {
      userText: 'actually i am not sad anymore. i am furious she told people first.',
      conversationHistory: [
        { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
        { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
      ],
      modeId: 'cross',
    },
    c2,
  )
  assert.equal(judged.detector.classification, 'NO_QUESTION')
  assert.equal(judged.agent.classification, 'UNNECESSARY_ACTIVITY_FORK')
  assert.equal(judged.agent.clean, false)
})

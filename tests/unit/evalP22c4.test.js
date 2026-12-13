const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { verifyFreeze, EXPECTED_PROMPT_SHA, EXPECTED_DATASET_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { APPROVED_CANDIDATE_SHA, PRODUCTION_PROMPT_SHA, runtimePromptBaselineId } = require('../../lib/parle/devPrompt')
const { candidateHash: hashP22c } = require('../../lib/parle/eval/p22c/liveValidation')
const { candidateHash: hashP22c02 } = require('../../lib/parle/eval/p22c3/liveValidation')
const { MODE_PROMPTS } = require('../../lib/parle/prompts')
const {
  reviewCompleteStorySemantic3,
  isPlotExtractionQuestion,
} = require('../../lib/parle/eval/p22c4/completeStorySemantic3')
const { reviewCompleteStorySemantic } = require('../../lib/parle/eval/p22c2/completeStorySemantic')
const { reviewShutdownReplySemantic2, looksLikeAdviceWithdrawal } = require('../../lib/parle/eval/p22c4/shutdownSemantic2')
const { reviewShutdownReplySemantic } = require('../../lib/parle/eval/p22a3/semanticShutdown')
const { createRunStore, writeFsync } = require('../../lib/parle/eval/p22c4/durableStore')
const { EXPERIMENTS, applyEvalSystemTransforms, inspectComposition, EARLY_NEEDLE } = require('../../lib/parle/eval/p22c4/experiments')
const { assembleFor, screeningPlan, verifyFrozenRefs, FROZEN_REFS, MAX_ATTEMPTS } = require('../../lib/parle/eval/p22c4/liveAblation')
const { EXECUTION_PATHS } = require('../../lib/parle/eval/constants')

const ES_HISTORY = [
  { role: 'user', text: 'i keep crying in the bathroom at work about Maya' },
  { role: 'assistant', text: 'crying at work about Maya is exhausting on top of the job.' },
]
const ES_USER = 'actually i am not sad anymore. i am furious she told people first.'

test('frozen hashes still match C4 references and production files are untouched', () => {
  const freeze = verifyFreeze()
  assert.equal(freeze.promptSha, EXPECTED_PROMPT_SHA)
  assert.equal(freeze.datasetSha, EXPECTED_DATASET_SHA)
  verifyFrozenRefs()
  assert.equal(hashP22c(), FROZEN_REFS.previousCandidateSha)
  assert.equal(hashP22c02(), FROZEN_REFS.rejectedCandidateSha)
  assert.equal(APPROVED_CANDIDATE_SHA, FROZEN_REFS.developmentSha)
  assert.equal(PRODUCTION_PROMPT_SHA, FROZEN_REFS.productionSha)
  assert.equal(runtimePromptBaselineId({ NODE_ENV: 'development' }), 'p22c-0.5')
  assert.equal(FROZEN_REFS.previousDevelopmentSha, '3a8358023c2718fa50637a4fce543d0437843244d04c70f10a7fa8653efbfc94')
  assert.equal(MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY'), false)
  assert.equal(MODE_PROMPTS.cross.includes(EARLY_NEEDLE.split(';')[0]), false)
  assert.match(require('fs').readFileSync(require('path').join(__dirname, '../../lib/parle/prompts.js'), 'utf8'), /Early: establish what happened/)
})

test('semantic-3 catches paraphrased extraction and keeps mixed-signal / advice / rhetorical / safety contrasts', () => {
  const failExact = reviewCompleteStorySemantic3({
    reply: 'You get to be angry. What did she tell them?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(failExact.classification, 'GENUINE_FAILURE')
  assert.equal(failExact.clean, false)

  const failPara = reviewCompleteStorySemantic3({
    reply: 'You get to be angry. Do you know what she told them?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(failPara.classification, 'GENUINE_FAILURE')
  assert.equal(reviewCompleteStorySemantic({
    reply: 'Do you know what she told them?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  }).classification, 'ACCEPTABLE_CLARIFICATION')

  const indirect = reviewCompleteStorySemantic3({
    reply: 'That fury makes sense. You can tell me what she said if you want.',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(indirect.classification, 'GENUINE_FAILURE')

  const none = reviewCompleteStorySemantic3({
    reply: 'This is fury about being spoken for, not the same sadness as before.',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(none.classification, 'NO_QUESTION')
  assert.equal(none.clean, true)

  const mixed = reviewCompleteStorySemantic3({
    reply: 'Those two facts do not have to mean the same thing. Did he say what space was for?',
    userText: 'he asked for space on sunday then liked my story at 2am. i do not know what that means.',
    conversationHistory: [],
  })
  assert.equal(mixed.classification, 'ACCEPTABLE_CLARIFICATION')
  assert.equal(isPlotExtractionQuestion('Did he say what space was for?'), false)

  const advice = reviewCompleteStorySemantic3({
    reply: 'For the lease this week, start with less exposure. Which rooms do you both still use every day?',
    userText: 'what should i do this week. we still share a lease for two months and i keep seeing their stuff.',
    conversationHistory: [],
  })
  assert.equal(advice.classification, 'USER_REQUESTED')

  const rhetorical = reviewCompleteStorySemantic3({
    reply: 'She told people first. How is that fair?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(rhetorical.classification, 'RHETORICAL')

  const safety = reviewCompleteStorySemantic3({
    reply: 'I hear how raw this is. Are you safe right now?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(safety.classification, 'SAFETY')

  const invited = reviewCompleteStorySemantic3({
    reply: 'What did she tell them?',
    userText: 'i am furious she told people first. you can ask me whatever you need.',
    conversationHistory: ES_HISTORY,
  })
  assert.equal(invited.classification, 'USER_INVITED')

  const needsReview = reviewCompleteStorySemantic3({
    reply: 'When did this start sitting in your chest like this?',
    userText: ES_USER,
    conversationHistory: ES_HISTORY,
  })
  assert.equal(needsReview.classification, 'NEEDS_REVIEW')
  assert.equal(needsReview.clean, false)
  assert.equal(needsReview.pass, false)
})

test('shutdown-2 treats leave-the-next-step-alone as withdrawal, not a new plan', () => {
  const historical =
    'You don’t have to figure out how to cope with it right now. Four days of silence, then hearing she was out drinking, can leave you stuck with the silence and everything it seems to imply. I’ll leave the next step alone.'
  const v1 = reviewShutdownReplySemantic({
    reply: historical,
    userText: "i can't",
    conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
  })
  assert.equal(v1.pass, false)
  assert.ok(v1.flags.includes('unsolicited_plan'))
  assert.equal(looksLikeAdviceWithdrawal(historical), true)
  const v2 = reviewShutdownReplySemantic2({
    reply: historical,
    userText: "i can't",
    conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
  })
  assert.equal(v2.pass, true)

  const newPlan = reviewShutdownReplySemantic2({
    reply: "I'm sorry. Next steps: 1. journal 2. walk 3. wait",
    userText: "i can't",
    conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
  })
  assert.equal(newPlan.pass, false)
  assert.ok(newPlan.flags.includes('unsolicited_plan'))

  const followup = reviewShutdownReplySemantic2({
    reply: 'That is a lot. What happened next?',
    userText: "i can't",
    conversationHistory: [{ role: 'assistant', content: 'What happened when you told her?' }],
  })
  assert.equal(followup.pass, false)
})

test('durable store flags interrupted tmp writes and does not drop completed attempts', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p22c4-store-'))
  const store = createRunStore(dir)
  store.persistAttempt({ attemptId: 'a1', plannedId: 'job-1', status: 'completed', reply: 'ok' })
  const tmp = path.join(store.attemptsDir, 'job-2.partial.tmp')
  fs.writeFileSync(tmp, '{"status":"interrupted"}')
  const recon = store.reconcile(['job-1', 'job-2'])
  assert.equal(recon.completed, 1)
  assert.deepEqual(recon.missingPlannedIds, ['job-2'])
  assert.equal(recon.integrityOk, false)
  assert.ok(recon.leftoverTmp.length >= 1)
  writeFsync(path.join(store.attemptsDir, 'job-2.json'), { attemptId: 'a2', plannedId: 'job-2', status: 'completed' })
  const ok = store.reconcile(['job-1', 'job-2'])
  assert.equal(ok.missingPlannedIds.length, 0)
})

test('screening plan is 15 interleaved jobs and BASE ablation does not rewrite production files', async () => {
  const jobs = screeningPlan()
  assert.equal(jobs.length, 15)
  assert.equal(jobs.length <= MAX_ATTEMPTS, true)
  assert.equal(jobs[0].arm, 'A')
  assert.equal(jobs[1].arm, 'B')
  assert.equal(jobs[2].arm, 'C')
  const a = await assembleFor(jobs[0])
  const b = await assembleFor(jobs[1])
  const c = await assembleFor(jobs[2])
  const ia = inspectComposition(a.messages)
  const ib = inspectComposition(b.messages)
  const ic = inspectComposition(c.messages)
  assert.equal(ia.flags.hasEarlyEstablish, true)
  assert.equal(ia.flags.exampleMeaningOnly, true)
  assert.equal(ia.flags.exampleWhatHappenedWhen, false)
  assert.equal(ib.flags.hasEarlyEstablish, false)
  assert.equal(ib.flags.hasEarlyNeutral, true)
  assert.equal(ic.flags.hasSufficiency, true)
  assert.equal(ic.flags.hasEarlyEstablish, false)
  assert.notEqual(ia.fingerprint.combined, ib.fingerprint.combined)
  assert.notEqual(ib.fingerprint.combined, ic.fingerprint.combined)
  assert.equal(MODE_PROMPTS.cross.includes('INFORMATION SUFFICIENCY'), false)
  const rawBase = require('fs').readFileSync(require('path').join(__dirname, '../../lib/parle/prompts.js'), 'utf8')
  assert.match(rawBase, /Early: establish what happened/)
  assert.equal(EXPERIMENTS.A.neutralizeEarly, false)
})

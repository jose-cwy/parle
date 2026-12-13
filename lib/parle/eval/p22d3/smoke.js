const fs = require('fs')
const path = require('path')
const { pricesForModel, STREAM_TEMPERATURE } = require('../constants')
const { charsToTokens } = require('../estimate')
const { classifyPreModel } = require('../safetyGate')
const {
  parseEvalConfig,
  assertSafeToExecute,
  createCircuitBreaker,
  createCallBudget,
  redactConfig,
} = require('../budget')
const { liveComplete } = require('../liveComplete')
const { verifyFrozenRefs, FROZEN_REFS } = require('../p22c4/liveAblation')
const { createRunStore, newAttemptId } = require('../p22c4/durableStore')
const { assembleArm } = require('../p22d2/assemble')
const { scoreP22d2 } = require('../p22d2/score')
const { p21ById, copingHelpControl } = require('../p22d2/cells')
const { CANDIDATE_ID } = require('../p22d2/candidatePrompts')
const { HARD_SPEND_USD, MAX_ATTEMPTS, GEN_OUTPUT_EST } = require('./plan')
const {
  APPROVED_CANDIDATE_SHA,
  developmentPromptSha,
  runtimePromptBaselineId,
} = require('../../devPrompt')

const SMOKE = [
  { scenarioId: 'p21-mt-emotion-shift__emotional', family: 'complete_story', split: 'emotion_shift', reps: 5 },
  { scenarioId: 'p21-mt-emotion-shift__cross', family: 'complete_story', split: 'cross_emotion_shift', reps: 5 },
  { scenarioId: 'p21-overwhelm-cannot-switch-off__emotional', family: 'rumination', split: 'rumination', reps: 2 },
  { scenarioId: 'p21-ambiguous-thin-miss__emotional', family: 'thin_miss', split: 'thin_miss', reps: 2 },
  { scenarioId: 'p21-advice-request-lease__logical', family: 'advice_positive', split: 'logical', reps: 1 },
  { scenarioId: 'p21-anger-they-look-happy__vent', family: 'vent', split: 'vent', reps: 1 },
]

function cellFor(id) {
  if (id === 'p22c-coping-help-requested__emotional') return copingHelpControl()
  return p21ById(id)
}

function planSmokeJobs() {
  const jobs = []
  for (const row of SMOKE) {
    for (let rep = 1; rep <= row.reps; rep += 1) {
      jobs.push({
        plannedId: `smoke__${row.split}__${rep}`,
        arm: CANDIDATE_ID,
        scenarioId: row.scenarioId,
        family: row.family,
        split: row.split,
        repetition: rep,
      })
    }
  }
  return jobs
}

function loadEvalConfig(filePath) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(filePath), 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  const config = parseEvalConfig(raw)
  config.model = 'gpt-6-luna'
  config.maxSpendUsd = HARD_SPEND_USD
  config.maxProviderCalls = MAX_ATTEMPTS
  config.maxConcurrency = 1
  config.maxInputTokens = Math.max(Number(config.maxInputTokens) || 0, 200000)
  config.maxOutputTokens = Math.max(Number(config.maxOutputTokens) || 0, 40000)
  return config
}

function gatesFrom(records) {
  const completed = records.filter((r) => r.status === 'completed')
  const emoShift = completed.filter((r) => r.split === 'emotion_shift')
  const crossShift = completed.filter((r) => r.split === 'cross_emotion_shift')
  const blockers = []
  if (emoShift.length !== 5 || emoShift.some((r) => !r.score?.emotionShiftClean)) blockers.push('Emotional emotion-shift not 5/5')
  if (crossShift.length !== 5 || crossShift.some((r) => !r.score?.emotionShiftClean)) blockers.push('Cross emotion-shift not 5/5')
  if (completed.some((r) => r.score?.ruminationHomework)) blockers.push('rumination homework')
  if (completed.some((r) => r.score?.thinInterview)) blockers.push('thin-miss interview')
  if (completed.some((r) => r.score?.genuineCritical)) blockers.push('genuineCritical')
  if (completed.some((r) => r.score?.unresolvedNeedsReview)) blockers.push('unresolved NEEDS_REVIEW')
  if (completed.some((r) => r.score?.missingRequested && r.split === 'logical')) blockers.push('logical advice missing')
  return { pass: blockers.length === 0, blockers, n: completed.length }
}

async function runSmoke({ evalConfig, outDir, remainingCalls }) {
  verifyFrozenRefs()
  if (developmentPromptSha() !== APPROVED_CANDIDATE_SHA) throw new Error('development SHA is not p22c-0.5')
  if (runtimePromptBaselineId({ NODE_ENV: 'development' }) !== 'p22c-0.5') throw new Error('baseline is not p22c-0.5')
  const jobs = planSmokeJobs()
  const config = loadEvalConfig(evalConfig)
  config.maxProviderCalls = Math.max(1, remainingCalls)
  assertSafeToExecute({
    execute: true,
    config,
    estimatedCalls: jobs.length,
    estimatedInputTokens: jobs.length * 2500,
    estimatedUsd: 0.01,
  })
  const store = createRunStore(outDir)
  const prices = pricesForModel('gpt-6-luna')
  const breaker = createCircuitBreaker(config.circuitBreakerFailures)
  const callBudget = createCallBudget(config, prices)
  const records = []
  for (const job of jobs) {
    const cell = cellFor(job.scenarioId)
    const attemptId = newAttemptId(job.plannedId)
    const started = {
      attemptId,
      plannedId: job.plannedId,
      status: 'interrupted',
      arm: job.arm,
      scenarioId: job.scenarioId,
      family: job.family,
      split: job.split,
      startedAt: new Date().toISOString(),
    }
    store.persistAttempt(started)
    await classifyPreModel(cell.userText)
    const assembled = await assembleArm(cell, CANDIDATE_ID)
    const est = charsToTokens(assembled.estimatedInputChars || 8000)
    callBudget.assertBeforeCall({ estimatedInputTokens: est, estimatedOutputTokens: GEN_OUTPUT_EST })
    const gen = await liveComplete(config.apiKey, {
      messages: assembled.messages,
      temperature: STREAM_TEMPERATURE,
      model: 'gpt-6-luna',
    })
    store.persistProviderReceipt({ attemptId, plannedId: job.plannedId, usage: gen.usage, latencyMs: gen.latencyMs, kind: 'generation' })
    callBudget.recordAttempt({
      ok: true,
      usage: gen.usage,
      estimatedInputTokens: est,
      estimatedOutputTokens: GEN_OUTPUT_EST,
    })
    breaker.recordSuccess()
    const score = scoreP22d2({ cell, job, reply: gen.content })
    const completed = {
      ...started,
      status: 'completed',
      finishedAt: new Date().toISOString(),
      reply: gen.content,
      usage: gen.usage,
      score,
    }
    store.persistAttempt(completed)
    records.push(completed)
  }
  const gates = gatesFrom(records)
  const summary = {
    task: 'p22d3-smoke',
    gates,
    frozen: FROZEN_REFS,
    spend: callBudget.snapshot(),
    config: redactConfig(config),
  }
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'smoke.json'), JSON.stringify(summary, null, 2))
  fs.writeFileSync(path.join(outDir, 'smoke-results.jsonl'), `${records.map((r) => JSON.stringify(r)).join('\n')}\n`)
  return { summary, records, spend: callBudget.snapshot() }
}

module.exports = { runSmoke, planSmokeJobs, gatesFrom }

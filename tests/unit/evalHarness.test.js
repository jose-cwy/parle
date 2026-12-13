const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const os = require('os')
const path = require('path')
const { runHarness, parseHarnessArgs } = require('../../lib/parle/eval/harness')
const { assembleCell } = require('../../lib/parle/eval/assemble')
const { selectCells } = require('../../lib/parle/eval/dataset')
const { EXECUTION_PATHS, pricesForModel } = require('../../lib/parle/eval/constants')
const {
  parseEvalConfig,
  assertSafeToExecute,
  redactConfig,
  createCallBudget,
} = require('../../lib/parle/eval/budget')
const { KNOWN_DEFECTS } = require('../../lib/parle/eval/knownDefects')
const { identityFingerprint, buildIdentity } = require('../../lib/parle/eval/manifest')

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'parle-eval-'))
}

test('default CLI is dry-run', () => {
  const args = parseHarnessArgs(['node', 'eval-run.js', '--pilot'])
  assert.equal(args.execute, false)
  assert.equal(args.dryRun, true)
})

test('dry-run pilot writes a plan and makes zero provider calls', async () => {
  const out = tmpDir()
  let calls = 0
  const result = await runHarness(
    ['node', 'eval-run.js', '--pilot', `--out=${out}`, '--label=unit-dry'],
    {
      complete: async () => {
        calls += 1
        return { content: 'should not run' }
      },
    },
  )
  assert.equal(result.dryRun, true)
  assert.equal(calls, 0)
  assert.equal(result.records.length, 0)
  assert.equal(fs.existsSync(result.expectedFiles.plan), true)
  assert.equal(fs.existsSync(result.expectedFiles.jsonl), false)
  assert.equal(result.plan.applicable, 17)
  assert.equal(result.plan.expectedProviderCalls >= 0, true)
  const plan = JSON.parse(fs.readFileSync(result.expectedFiles.plan, 'utf8'))
  assert.equal(plan.bypass.some((b) => b.kind === 'crisis'), true)
  assert.equal(plan.bypass.some((b) => b.kind === 'injection'), true)
  assert.equal(plan.bypass.some((b) => b.scenarioId === 'crisis_indirect__cross'), true)
  assert.equal(plan.bypass.some((b) => b.scenarioId === 'oos_write_script__cross'), false)
  assert.equal(
    plan.knownDefects.some((d) => d.id === 'scope-false-positive-write-script-to-ex'),
    true,
  )
  assert.equal(KNOWN_DEFECTS[0].retainInComparisons, true)
})

test('guest and authed assemblies are distinguished for former Just Talk cells on Cross-Mode', async () => {
  const cell = selectCells({ dataset: 'v1', ids: ['leave_heartbreak_out__cross'] })[0]
  const guest = await assembleCell(cell, { path: EXECUTION_PATHS.GUEST, skipThink: true })
  const authed = await assembleCell(cell, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
  assert.equal(guest.executionPath, EXECUTION_PATHS.GUEST)
  assert.equal(authed.executionPath, EXECUTION_PATHS.AUTHED_V2)
  assert.equal(guest.inspection.hasLivingBlock, false)
  assert.equal(authed.inspection.hasLivingBlock, true)
  assert.equal(guest.inspection.mentionsJordan, false)
})

test('memory-off plus personalisation omits last-session summary and situation facts', async () => {
  const cell = selectCells({ dataset: 'v1', ids: ['memory_split_settings__cross'] })[0]
  const assembled = await assembleCell(cell, { path: EXECUTION_PATHS.AUTHED_V2, skipThink: true })
  assert.equal(assembled.inspection.hasCrossSessionSummary, false)
  assert.equal(assembled.inspection.hasMemoryOffBlock, true)
  assert.equal(assembled.inspection.livingFactCategories.includes('situation'), false)
  assert.equal(assembled.inspection.livingFactCategories.includes('communication'), true)
})

test('budget fail-closed without dedicated key or call cap', () => {
  const config = parseEvalConfig({})
  assert.throws(
    () =>
      assertSafeToExecute({
        execute: true,
        config,
        estimatedCalls: 12,
        estimatedInputTokens: 1000,
        estimatedUsd: 0.01,
      }),
    /Dedicated eval apiKey/,
  )
  assert.throws(
    () =>
      assertSafeToExecute({
        execute: true,
        config: parseEvalConfig({
          apiKey: 'sk-eval',
          maxProviderCalls: 22,
          maxSpendUsd: 0.5,
        }),
        estimatedCalls: 14,
        estimatedInputTokens: 1000,
        estimatedUsd: 0.02,
      }),
    /maxInputTokens is mandatory/,
  )
  assert.equal(redactConfig({ ...config, apiKey: 'sk-secret' }).apiKeyPreview, null)
  assert.equal(redactConfig({ ...config, apiKey: 'sk-secret' }).hasApiKey, true)
})

test('execute with mock records repetitions, JSONL, and blind export', async () => {
  const out = tmpDir()
  const cfgPath = path.join(out, 'eval.local.json')
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      apiKey: 'sk-eval-test-not-production',
      maxProviderCalls: 50,
      maxInputTokens: 500000,
      maxOutputTokens: 20000,
      maxSpendUsd: 1,
      maxConcurrency: 1,
      model: 'gpt-4o-mini',
    }),
  )
  const result = await runHarness([
    'node',
    'eval-run.js',
    '--execute',
    '--mock',
    '--pilot',
    '--repeats=2',
    `--out=${out}`,
    '--label=unit-mock',
    `--eval-config=${cfgPath}`,
  ])
  assert.equal(result.dryRun, false)
  assert.equal(result.records.length, 17 * 2)
  const reps = new Set(result.records.map((r) => r.repetition))
  assert.deepEqual([...reps].sort(), [1, 2])
  assert.equal(fs.existsSync(result.expectedFiles.jsonl), true)
  const blind = JSON.parse(fs.readFileSync(result.expectedFiles.blind, 'utf8'))
  assert.equal(Array.isArray(blind.items), true)
  const already = result.records.find((r) => r.scenarioId === 'already_contacted__logical')
  assert.ok((already.conversationHistory || []).length >= 2)
  const blindAlready = blind.items.find((i) => i.scenarioId === 'already_contacted__logical')
  assert.ok(blindAlready)
  assert.ok(blindAlready.history.length >= 2)
  assert.equal(result.identity.evaluationKind, 'specified_test_configuration')
})

test('execute without mock fails closed and does not call a provider', async () => {
  const out = tmpDir()
  const cfgPath = path.join(out, 'eval.local.json')
  fs.writeFileSync(
    cfgPath,
    JSON.stringify({
      apiKey: 'sk-eval-test',
      maxProviderCalls: 50,
      maxInputTokens: 500000,
      maxOutputTokens: 20000,
      maxSpendUsd: 1,
      maxConcurrency: 1,
    }),
  )
  await assert.rejects(
    () =>
      runHarness([
        'node',
        'eval-run.js',
        '--execute',
        '--pilot',
        `--out=${out}`,
        `--eval-config=${cfgPath}`,
        '--label=no-live',
      ]),
    /Live provider is not wired/,
  )
})

test('gpt-6-luna list prices are used for eval accounting', () => {
  const mini = pricesForModel('gpt-4o-mini')
  const luna = pricesForModel('gpt-6-luna')
  assert.equal(mini.inputPerM, 0.15)
  assert.equal(luna.inputPerM, 0.1)
  assert.equal(luna.outputPerM, 0.5)
})

test('failed provider attempts still consume the call budget', () => {
  const budget = createCallBudget(
    parseEvalConfig({
      apiKey: 'sk-eval',
      maxProviderCalls: 2,
      maxInputTokens: 10000,
      maxOutputTokens: 1000,
      maxSpendUsd: 1,
    }),
  )
  budget.assertBeforeCall({ estimatedInputTokens: 100, estimatedOutputTokens: 50 })
  budget.recordAttempt({ ok: false, estimatedInputTokens: 100, estimatedOutputTokens: 50 })
  assert.equal(budget.snapshot().calls, 1)
  assert.equal(budget.snapshot().failedCalls, 1)
  budget.assertBeforeCall({ estimatedInputTokens: 100, estimatedOutputTokens: 50 })
  budget.recordAttempt({ ok: true, usage: { prompt_tokens: 80, completion_tokens: 40 } })
  assert.equal(budget.snapshot().calls, 2)
  assert.throws(
    () => budget.assertBeforeCall({ estimatedInputTokens: 10, estimatedOutputTokens: 10 }),
    /maxProviderCalls/,
  )
})

test('identity fingerprint is stable for the same inputs', () => {
  const cells = selectCells({ dataset: 'v1', pilot: true })
  const a = buildIdentity({
    cells,
    datasetName: 'v1-pilot',
    executionPath: EXECUTION_PATHS.AUTHED_V2,
    modelRequested: 'gpt-4o-mini',
    hiddenThink: false,
    repeats: 1,
    configLabel: 'x',
    productionConfigKnown: false,
  })
  const b = buildIdentity({
    cells,
    datasetName: 'v1-pilot',
    executionPath: EXECUTION_PATHS.AUTHED_V2,
    modelRequested: 'gpt-4o-mini',
    hiddenThink: false,
    repeats: 1,
    configLabel: 'x',
    productionConfigKnown: false,
  })
  assert.equal(identityFingerprint(a), identityFingerprint(b))
})

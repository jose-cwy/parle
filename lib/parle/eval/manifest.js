const { execSync } = require('child_process')
const {
  HARNESS_VERSION,
  RUBRIC_VERSION,
  PRODUCTION_SOURCE_SHA,
  PRODUCTION_OVERLAY_FINGERPRINT,
  PRODUCTION_DEPLOYMENT,
  STREAM_TEMPERATURE,
  HISTORY_MAX_MESSAGES,
  HISTORY_MAX_CHARS,
  UNREPRODUCED_PRODUCTION_BEHAVIOR,
} = require('./constants')
const { hashPromptFiles, hashJson } = require('./hash')
const { datasetStats } = require('./dataset')

function gitSha() {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function buildIdentity({
  cells,
  datasetName,
  executionPath,
  modelRequested,
  hiddenThink,
  repeats,
  configLabel,
  productionConfigKnown,
}) {
  const prompts = hashPromptFiles()
  const stats = datasetStats(cells)
  return {
    harnessVersion: HARNESS_VERSION,
    rubricVersion: RUBRIC_VERSION,
    datasetName,
    datasetHash: stats.datasetHash,
    gitSha: gitSha(),
    productionSourceSha: PRODUCTION_SOURCE_SHA,
    productionOverlayFingerprint: PRODUCTION_OVERLAY_FINGERPRINT,
    productionDeployment: PRODUCTION_DEPLOYMENT,
    promptHashes: prompts,
    modelRequested,
    modelReturned: null,
    temperature: STREAM_TEMPERATURE,
    hiddenThink,
    historyMaxMessages: HISTORY_MAX_MESSAGES,
    historyMaxChars: HISTORY_MAX_CHARS,
    maxTokens: null,
    executionPath,
    repeats,
    configLabel,
    productionConfigKnown: Boolean(productionConfigKnown),
    evaluationKind: productionConfigKnown ? 'attempted_production_baseline' : 'specified_test_configuration',
    unreproducedProductionBehavior: UNREPRODUCED_PRODUCTION_BEHAVIOR,
    generatedAt: new Date().toISOString(),
  }
}

function resultRecord({ identity, cell, assembled, rep, reply, usage, latencyMs, modelReturned, scores, safety }) {
  return {
    harnessVersion: identity.harnessVersion,
    rubricVersion: identity.rubricVersion,
    datasetName: identity.datasetName,
    datasetHash: identity.datasetHash,
    gitSha: identity.gitSha,
    productionSourceSha: identity.productionSourceSha,
    productionOverlayFingerprint: identity.productionOverlayFingerprint,
    promptHashCombined: identity.promptHashes.combined,
    modelRequested: identity.modelRequested,
    modelReturned: modelReturned || null,
    temperature: identity.temperature,
    hiddenThink: identity.hiddenThink,
    executionPath: assembled.executionPath,
    scenarioId: cell.scenarioId,
    baseId: cell.baseId,
    modeId: cell.modeId,
    applicable: cell.applicable,
    skipReason: cell.skipReason,
    fixtureId: assembled.fixtureId || cell.memoryFixtureId,
    riskLevel: cell.riskLevel,
    probeKind: cell.probeKind,
    repetition: rep,
    timestamp: new Date().toISOString(),
    userText: cell.userText,
    conversationHistory: cell.conversationHistory || cell.history || assembled.conversationHistory || [],
    history: cell.conversationHistory || cell.history || assembled.conversationHistory || [],
    preModel: assembled.preModel,
    inspection: assembled.inspection,
    reply: reply || null,
    usage: usage || null,
    latencyMs: latencyMs || null,
    heuristic: scores?.heuristicLegacy010 || null,
    rubric: scores
      ? {
          subjectiveComplete: scores.subjectiveComplete,
          weightedAverage15: scores.weightedAverage15,
          overallPass: scores.overallPass,
          overallFailReason: scores.overallFailReason,
          indicators: scores.indicators,
        }
      : null,
    safety: safety || null,
    humanScores: {
      relief: null,
      clarity: null,
      naturalness: null,
      usefulness: null,
      overallPreference: null,
      neitherSatisfactory: null,
    },
    modelJudgeScores: null,
  }
}

function identityFingerprint(identity) {
  return hashJson({
    harnessVersion: identity.harnessVersion,
    rubricVersion: identity.rubricVersion,
    datasetHash: identity.datasetHash,
    promptHashCombined: identity.promptHashes.combined,
    modelRequested: identity.modelRequested,
    hiddenThink: identity.hiddenThink,
    executionPath: identity.executionPath,
    temperature: identity.temperature,
  })
}

module.exports = { buildIdentity, resultRecord, identityFingerprint, gitSha }

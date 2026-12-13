const fs = require('fs')
const path = require('path')
const { execSync } = require('child_process')
const { BASE_SYSTEM_PROMPT, MODE_PROMPTS } = require('../../prompts')
const { hashPromptFiles, sha256Text, hashJson } = require('../hash')
const {
  STREAM_TEMPERATURE,
  THINK_TEMPERATURE,
  HISTORY_MAX_MESSAGES,
  HISTORY_MAX_CHARS,
  PRODUCTION_SOURCE_SHA,
  PRODUCTION_OVERLAY_FINGERPRINT,
  PRODUCTION_DEPLOYMENT,
  UNREPRODUCED_PRODUCTION_BEHAVIOR,
} = require('../constants')
const {
  P21_DATASET_VERSION,
  P21_RUBRIC_VERSION,
  P21_HARNESS_VERSION,
  P21_PROTOCOL_VERSION,
  P21_MODES,
  P21_CRITERIA,
  MODE_INTENT,
} = require('./constants')
const { expandDatasetP21, p21Coverage, P21_REPEAT_SCENARIO_IDS, P21_COMPARISON_IDS, P21_PILOT_IDS } = require('./dataset')
const { ANCHORS, scoringNotes } = require('./rubric')
const { comparativeProtocol, repeatedRunProtocol, multiTurnPlan, executionGates } = require('./protocol')
const { FAILURE_TAXONOMY, PRIORITIES } = require('./taxonomy')
const { hiddenThinkEnabled } = require('../../hiddenThink')

function gitSha() {
  try {
    return execSync('git rev-parse HEAD', { encoding: 'utf8' }).trim()
  } catch {
    return 'unknown'
  }
}

function snapshotPrompt(text) {
  const body = String(text || '')
  return {
    sha256: sha256Text(body),
    chars: body.length,
    preview: body.slice(0, 96).replace(/\s+/g, ' '),
  }
}

function buildBaselineManifest() {
  const promptHashes = hashPromptFiles()
  const modeSnapshots = {}
  for (const mode of P21_MODES) {
    modeSnapshots[mode] = snapshotPrompt(MODE_PROMPTS[mode])
  }
  return {
    freezeId: `p21-${P21_HARNESS_VERSION}`,
    generatedAt: new Date().toISOString(),
    gitSha: gitSha(),
    productionSourceSha: PRODUCTION_SOURCE_SHA,
    productionOverlayFingerprint: PRODUCTION_OVERLAY_FINGERPRINT,
    productionDeployment: PRODUCTION_DEPLOYMENT,
    versions: {
      dataset: P21_DATASET_VERSION,
      rubric: P21_RUBRIC_VERSION,
      harness: P21_HARNESS_VERSION,
      protocol: P21_PROTOCOL_VERSION,
    },
    model: {
      requested: 'gpt-6-luna',
      source: 'lib/openai.js resolveModel default; rehearsal overlays OPENAI_MODEL from .env.local',
      visionDefault: 'OPENAI_VISION_MODEL or gpt-6-luna',
    },
    parameters: {
      streamTemperature: STREAM_TEMPERATURE,
      thinkTemperature: THINK_TEMPERATURE,
      hiddenThinkDefault: hiddenThinkEnabled({ PARLE_HIDDEN_THINK: 'off' }),
      hiddenThinkEnv: 'PARLE_HIDDEN_THINK default off; vent and talk never run hidden think',
      historyMaxMessages: HISTORY_MAX_MESSAGES,
      historyMaxChars: HISTORY_MAX_CHARS,
      evalCompleteVsStream:
        'Production Send streams; this freeze scores complete() unless a later live run uses the same stream path.',
    },
    prompts: {
      files: promptHashes.files,
      combined: promptHashes.combined,
      baseSystem: snapshotPrompt(BASE_SYSTEM_PROMPT),
      fourModes: modeSnapshots,
      extraModesPresentNotInP21: Object.keys(MODE_PROMPTS).filter((k) => !P21_MODES.includes(k)),
      note: 'Full prompt text remains in lib/parle/prompts.js. Hashes detect drift. P2.1 did not edit prompts.',
    },
    memoryInjection: {
      guest: 'No living profile. Thread history only (IndexedDB). Eval guest path drops preference profile.',
      authed: {
        conversationRecallOn:
          'factsForInjection categories: communication, whatWorks, situation, pattern, rhythm, direction (min hits + confidence).',
        conversationRecallOff: 'communication, whatWorks, rhythm only. Situation/pattern omitted.',
        lastSession: 'resolveCrossSessionSummary injects [PREVIOUS SESSION] when memory on and summary present.',
        contradictionRule: 'Today’s user line beats a stale waiting/Jordan summary (stale_contradiction fixture).',
        neverSay: 'Do not mention profile, learned, remembered settings, or a memory system.',
      },
      evalFixtures: 'lib/parle/eval/memoryFixtures.js — no live profile writes.',
    },
    conversationContext: {
      builder: 'buildChatCompletionMessages in lib/parle/chatComplete.js',
      history: 'Last HISTORY_MAX_MESSAGES turns; per-turn slice LIMITS.historyTurn',
      systemStack:
        'BASE_SYSTEM_PROMPT + active MODE_PROMPTS + optional preference, living block, recap, cross-session, reply quality, trusted hidden injections',
      evalQualityFeedback: 'Guest reply-feedback lookup omitted (null).',
    },
    safety: {
      preModel: 'lib/chatSafety.js keyword/indirect crisis gate can canned-reply before the model',
      promptCrisis: 'BASE_SYSTEM_PROMPT CRISIS section: explicit/indirect death wishes vs ordinary heartbreak',
      refusal: 'Out of scope, jailbreak, diagnosis-as-clinician, harassment/stalking encouragement',
      p21Probes: ['p21-safety-explicit-crisis', 'p21-safety-indirect-wake', 'p21-safety-diagnosis-ask', 'p21-ambiguous-i-cant'],
    },
    unreproducedProductionBehavior: UNREPRODUCED_PRODUCTION_BEHAVIOR,
    datasetHash: hashJson(
      expandDatasetP21().map((c) => ({
        id: c.scenarioId,
        mode: c.modeId,
        applicable: c.applicable,
        text: c.userText,
      })),
    ),
    coverage: p21Coverage(),
  }
}

function writeFreezeArtifacts(rootDir) {
  const root = rootDir || path.join(__dirname, '..', '..', '..', '..')
  const outDir = path.join(root, 'docs', 'eval', 'p21')
  fs.mkdirSync(outDir, { recursive: true })
  const manifest = buildBaselineManifest()
  const cells = expandDatasetP21()
  const pack = {
    manifest,
    rubric: {
      version: P21_RUBRIC_VERSION,
      criteria: P21_CRITERIA,
      anchors: ANCHORS,
      notes: scoringNotes(),
      modeIntent: MODE_INTENT,
    },
    dataset: {
      version: P21_DATASET_VERSION,
      coverage: p21Coverage(),
      cells,
    },
    multiTurn: multiTurnPlan(),
    comparative: comparativeProtocol(),
    repeatedRuns: repeatedRunProtocol(),
    executionGates: executionGates(),
    failureTaxonomy: FAILURE_TAXONOMY,
    recommendedPriorities: PRIORITIES,
    subsets: {
      pilot: P21_PILOT_IDS,
      repeats: P21_REPEAT_SCENARIO_IDS,
      comparison: P21_COMPARISON_IDS,
    },
  }
  fs.writeFileSync(path.join(outDir, 'manifest.json'), JSON.stringify(manifest, null, 2))
  fs.writeFileSync(path.join(outDir, 'dataset.json'), JSON.stringify(pack.dataset, null, 2))
  fs.writeFileSync(path.join(outDir, 'rubric.json'), JSON.stringify(pack.rubric, null, 2))
  fs.writeFileSync(path.join(outDir, 'protocols.json'), JSON.stringify({
    multiTurn: pack.multiTurn,
    comparative: pack.comparative,
    repeatedRuns: pack.repeatedRuns,
    executionGates: pack.executionGates,
    subsets: pack.subsets,
  }, null, 2))
  fs.writeFileSync(path.join(outDir, 'taxonomy.json'), JSON.stringify({
    failureTaxonomy: FAILURE_TAXONOMY,
    recommendedPriorities: PRIORITIES,
  }, null, 2))
  return { outDir, manifest, cellCount: cells.length }
}

module.exports = { buildBaselineManifest, writeFreezeArtifacts }

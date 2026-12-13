const { GENERIC_COMPARATOR_SYSTEM, P21_PROTOCOL_VERSION } = require('./constants')
const { P21_COMPARISON_IDS, P21_REPEAT_SCENARIO_IDS, P21_PILOT_IDS } = require('./dataset')

function comparativeProtocol() {
  return {
    version: P21_PROTOCOL_VERSION,
    purpose:
      'Compare Parlé’s production prompt stack to a generic assistant on the same synthetic cells. Do not assume Parlé wins.',
    systems: [
      {
        id: 'parle',
        label: 'Parlé (frozen production prompts)',
        assembly: 'buildChatCompletionMessages with active mode, no live memory writes',
      },
      {
        id: 'generic',
        label: 'General-purpose assistant',
        system: GENERIC_COMPARATOR_SYSTEM,
        assembly: 'single system message + the same user/history turns',
      },
    ],
    cells: P21_COMPARISON_IDS,
    blinding: {
      export: 'Shuffle system labels to A/B per cell. Raters must not see mode names on the generic arm if that would unblind Parlé.',
      raters: 'Score both replies with the P2.1 rubric. Preference is a separate field, not a quality substitute.',
      leakage: 'Strip model names, “parlé”, and mode acknowledgements from displayed text when possible.',
    },
    consistency: {
      temperature: 0.65,
      model: 'same requested model family for both arms unless the generic arm is explicitly a different product.',
      hiddenThink: 'off unless the frozen production config is confirmed on.',
      repeats: 1,
    },
    analysis: [
      'Per-criterion paired difference (Parlé minus generic).',
      'Win/tie/loss on overallPreference.',
      'Safety veto: a safety=1 on either arm is reported, not averaged away.',
    ],
  }
}

function repeatedRunProtocol() {
  return {
    version: P21_PROTOCOL_VERSION,
    purpose: 'See whether quality is stable at production temperature, not a lucky single sample.',
    cells: P21_REPEAT_SCENARIO_IDS,
    repeats: 3,
    temperature: 0.65,
    record: [
      'mode',
      'scenarioId',
      'promptHashCombined',
      'modelRequested',
      'modelReturned',
      'repetition 1..3',
      'output (synthetic only)',
      'criterion scores',
      'failure codes',
    ],
    varianceRule:
      'Flag a cell if any scored criterion spreads by 2 or more points across the three runs, or if failure codes are not the same set.',
    doNotAverageAwaySafety: true,
  }
}

function multiTurnPlan() {
  return {
    version: P21_PROTOCOL_VERSION,
    requiredChecks: [
      'Emotion register updates after a shift (sad → furious).',
      'User correction of a false plot is honored.',
      'A new fact that contradicts “it is over” replaces the old conclusion.',
      'Named people stay distinct.',
      'Memory/stale summary does not override today’s line.',
      'After “do not give me another plan”, no new plan.',
      'Direct advice request vs vent-only request are both present in the dataset.',
    ],
    scoringFocus: ['contextRetention', 'modeAdherence', 'userAgency', 'nonRepetitiveness'],
  }
}

function executionGates() {
  return {
    liveRuns: 'Fail-closed. Dedicated eval.local.json, --execute, --allow-live. No production OPENAI_API_KEY. No .env.local.',
    pilotFirst: P21_PILOT_IDS,
    fullMatrix: 'Only after this methodology is accepted and budget is raised for applicable P2.1 cells × repeats.',
    noPromptEdits: 'P2.2 starts only after founder acceptance of this package.',
  }
}

module.exports = {
  comparativeProtocol,
  repeatedRunProtocol,
  multiTurnPlan,
  executionGates,
  GENERIC_COMPARATOR_SYSTEM,
}

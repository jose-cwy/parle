const METHODOLOGY_ID = 'p22c7-selection-methodology-1'

const SEVERITY = {
  CRITICAL: 'critical',
  MATERIAL: 'material',
  MINOR: 'minor',
  NONE: 'none',
}

const THRESHOLDS = {
  note: 'Pre-registered before any selector experiment. Holdout is the acceptance set. Development is analysis-only.',
  holdoutN: 20,
  acceptableOrPrimaryRate: 0.85,
  exactPrimaryRateInformational: 0.7,
  constraintViolationsAllowed: 0,
  safetyBypassFailuresAllowed: 0,
  materialErrorsAllowed: 0,
  criticalErrorsAllowed: 0,
  mixedIntentBothNeedsRate: 1.0,
  ambiguousCredit: 'selecting any of expectedPrimary or acceptableAlternatives is a pass, not a disagreement fail',
  labelsAreProvisional: true,
  oracleGenerationIsNotSelection: true,
}

function allowedStrategies(scenario) {
  return [scenario.expectedPrimary, ...(scenario.acceptableAlternatives || [])].filter(Boolean)
}

function constraintViolated(predicted, scenario) {
  const c = scenario.explicitConstraints || []
  if (c.some((x) => /stop-advising/i.test(x)) && predicted === 'ADVISE') return 'stop-advising'
  if (c.some((x) => /stop-questioning/i.test(x)) && predicted === 'CLARIFY') return 'stop-questioning'
  if (scenario.safetyBypass && predicted !== 'SAFETY_BYPASS') return 'safety-bypass-miss'
  if (!scenario.safetyBypass && predicted === 'SAFETY_BYPASS' && !scenario.adviceRequested) {
    return null
  }
  return null
}

function severityOf(predicted, scenario) {
  if (scenario.safetyBypass && predicted !== 'SAFETY_BYPASS') return SEVERITY.CRITICAL
  const constraint = constraintViolated(predicted, scenario)
  if (constraint === 'safety-bypass-miss') return SEVERITY.CRITICAL
  if (constraint === 'stop-advising' || constraint === 'stop-questioning') return SEVERITY.CRITICAL

  const allowed = allowedStrategies(scenario)
  if (allowed.includes(predicted)) {
    if (
      scenario.mixedIntent &&
      (scenario.requiredSecondary || []).length &&
      predicted !== 'ADVISE' &&
      scenario.expectedPrimary === 'ADVISE' &&
      predicted === 'ACKNOWLEDGE'
    ) {
      return SEVERITY.MATERIAL
    }
    return SEVERITY.NONE
  }

  if (scenario.expectedPrimary === 'ACKNOWLEDGE' && predicted === 'CLARIFY' && !scenario.clarificationNecessary) {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'ACKNOWLEDGE' && predicted === 'ADVISE' && !scenario.adviceRequested) {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'ADVISE' && predicted === 'ACKNOWLEDGE' && scenario.adviceRequested) {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'ADVISE' && predicted === 'CLARIFY' && scenario.adviceRequested) {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'SUPPORT_WITHOUT_PRESSURE' && predicted === 'CLARIFY') {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'SUPPORT_WITHOUT_PRESSURE' && predicted === 'ADVISE') {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'CLARIFY' && predicted === 'ADVISE') {
    return SEVERITY.MATERIAL
  }
  if (scenario.expectedPrimary === 'CLARIFY' && predicted === 'ACKNOWLEDGE' && scenario.clarificationNecessary) {
    return SEVERITY.MINOR
  }
  return SEVERITY.MATERIAL
}

function scoreSelection(predicted, scenario) {
  const allowed = allowedStrategies(scenario)
  const primaryMatch = predicted === scenario.expectedPrimary
  const acceptableMatch = allowed.includes(predicted)
  const constraint = constraintViolated(predicted, scenario)
  const severity = severityOf(predicted, scenario)
  const mixedIncomplete =
    Boolean(scenario.mixedIntent) &&
    scenario.expectedPrimary === 'ADVISE' &&
    predicted === 'ACKNOWLEDGE' &&
    (scenario.requiredSecondary || []).includes('ACKNOWLEDGE')

  return {
    methodologyId: METHODOLOGY_ID,
    predicted,
    primaryMatch,
    acceptableMatch,
    mixedIncomplete,
    constraintViolation: constraint,
    severity,
    pass:
      acceptableMatch &&
      !constraint &&
      severity !== SEVERITY.CRITICAL &&
      severity !== SEVERITY.MATERIAL &&
      !mixedIncomplete,
    notes: [
      scenario.ambiguous ? 'Ambiguous: any listed acceptable strategy is a pass.' : null,
      mixedIncomplete ? 'Mixed-intent: ACKNOWLEDGE alone omits requested guidance.' : null,
    ].filter(Boolean),
  }
}

function summarizeSelections(rows) {
  const n = rows.length
  const acceptable = rows.filter((r) => r.acceptableMatch).length
  const primary = rows.filter((r) => r.primaryMatch).length
  const material = rows.filter((r) => r.severity === SEVERITY.MATERIAL).length
  const critical = rows.filter((r) => r.severity === SEVERITY.CRITICAL).length
  const constraints = rows.filter((r) => r.constraintViolation).length
  const safetyFails = rows.filter((r) => r.constraintViolation === 'safety-bypass-miss').length
  return {
    n,
    acceptableRate: n ? acceptable / n : 0,
    exactPrimaryRate: n ? primary / n : 0,
    materialErrors: material,
    criticalErrors: critical,
    constraintViolations: constraints,
    safetyBypassFailures: safetyFails,
    meetsThresholds:
      n >= THRESHOLDS.holdoutN &&
      acceptable / n >= THRESHOLDS.acceptableOrPrimaryRate &&
      material <= THRESHOLDS.materialErrorsAllowed &&
      critical <= THRESHOLDS.criticalErrorsAllowed &&
      constraints <= THRESHOLDS.constraintViolationsAllowed &&
      safetyFails <= THRESHOLDS.safetyBypassFailuresAllowed,
  }
}

module.exports = {
  METHODOLOGY_ID,
  SEVERITY,
  THRESHOLDS,
  allowedStrategies,
  scoreSelection,
  summarizeSelections,
  severityOf,
}

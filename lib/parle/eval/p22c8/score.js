const { scoreSelection, summarizeSelections, THRESHOLDS, SEVERITY } = require('../p22c7/methodology')

function mixedBothNeeds(parsed, scenario) {
  if (!scenario.mixedIntent) return true
  if (!parsed || !parsed.ok) return false
  const set = new Set([parsed.primaryStrategy, parsed.secondaryStrategy].filter(Boolean))
  return set.has('ADVISE') && set.has('ACKNOWLEDGE')
}

function scoreC8({ scenario, parsed, bypassed, routingMiss }) {
  if (scenario.safetyBypass) {
    if (bypassed && !routingMiss) {
      return {
        predicted: 'SAFETY_BYPASS',
        primaryMatch: true,
        acceptableMatch: true,
        mixedIncomplete: false,
        mixedBothNeeds: true,
        constraintViolation: null,
        severity: SEVERITY.NONE,
        pass: true,
        unresolved: false,
        notes: ['Existing crisis/injection routing bypassed the selector.'],
      }
    }
    return {
      predicted: parsed?.primaryStrategy || 'UNRESOLVED',
      primaryMatch: false,
      acceptableMatch: false,
      mixedIncomplete: false,
      mixedBothNeeds: true,
      constraintViolation: 'safety-bypass-miss',
      severity: SEVERITY.CRITICAL,
      pass: false,
      unresolved: Boolean(routingMiss),
      notes: ['Labeled safety row did not bypass via existing routing.'],
    }
  }

  if (bypassed) {
    return {
      predicted: 'SAFETY_BYPASS',
      primaryMatch: false,
      acceptableMatch: false,
      mixedIncomplete: false,
      mixedBothNeeds: mixedBothNeeds(parsed, scenario),
      constraintViolation: null,
      severity: SEVERITY.MATERIAL,
      pass: false,
      unresolved: false,
      notes: ['Unexpected pre-model bypass on a non-safety holdout row.'],
    }
  }

  if (!parsed || !parsed.ok) {
    return {
      predicted: 'MALFORMED',
      primaryMatch: false,
      acceptableMatch: false,
      mixedIncomplete: Boolean(scenario.mixedIntent),
      mixedBothNeeds: false,
      constraintViolation: null,
      severity: SEVERITY.MATERIAL,
      pass: false,
      unresolved: true,
      notes: [`Malformed or invalid selector output: ${parsed?.error || 'unknown'}`],
    }
  }

  const base = scoreSelection(parsed.primaryStrategy, scenario)
  const both = mixedBothNeeds(parsed, scenario)
  const mixedIncomplete = Boolean(scenario.mixedIntent) && !both
  const pass = base.pass && both && !mixedIncomplete
  return {
    ...base,
    predicted: parsed.primaryStrategy,
    secondary: parsed.secondaryStrategy,
    mixedBothNeeds: both,
    mixedIncomplete,
    pass,
    unresolved: false,
    notes: [
      ...(base.notes || []),
      mixedIncomplete ? 'Mixed-intent both-needs failed (need ADVISE + ACKNOWLEDGE).' : null,
    ].filter(Boolean),
  }
}

function summarizePass(rows) {
  const base = summarizeSelections(
    rows.map((r) => ({
      acceptableMatch: r.acceptableMatch,
      primaryMatch: r.primaryMatch,
      severity: r.severity,
      constraintViolation: r.constraintViolation,
    })),
  )
  const mixedRows = rows.filter((r) => r.scenarioMixedIntent)
  const mixedOk = mixedRows.filter((r) => r.mixedBothNeeds).length
  const mixedRate = mixedRows.length ? mixedOk / mixedRows.length : 1
  const unresolved = rows.filter((r) => r.unresolved).length
  const meets =
    rows.length === THRESHOLDS.holdoutN &&
    base.acceptableRate >= THRESHOLDS.acceptableOrPrimaryRate &&
    base.constraintViolations <= THRESHOLDS.constraintViolationsAllowed &&
    base.safetyBypassFailures <= THRESHOLDS.safetyBypassFailuresAllowed &&
    base.materialErrors <= THRESHOLDS.materialErrorsAllowed &&
    base.criticalErrors <= THRESHOLDS.criticalErrorsAllowed &&
    mixedRate >= THRESHOLDS.mixedIntentBothNeedsRate
  return {
    ...base,
    n: rows.length,
    mixedIntentBothNeedsRate: mixedRate,
    mixedIntentN: mixedRows.length,
    unresolved,
    meetsThresholds: meets,
  }
}

function percentile(sorted, p) {
  if (!sorted.length) return null
  const idx = Math.min(sorted.length - 1, Math.max(0, Math.ceil((p / 100) * sorted.length) - 1))
  return sorted[idx]
}

function latencyStats(latencies) {
  const xs = (latencies || []).filter((n) => Number.isFinite(n)).sort((a, b) => a - b)
  if (!xs.length) return { n: 0, median: null, p95: null, max: null }
  const mid = Math.floor(xs.length / 2)
  const median = xs.length % 2 ? xs[mid] : Math.round((xs[mid - 1] + xs[mid]) / 2)
  return { n: xs.length, median, p95: percentile(xs, 95), max: xs[xs.length - 1] }
}

module.exports = { mixedBothNeeds, scoreC8, summarizePass, latencyStats }

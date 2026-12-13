const fs = require('fs')
const path = require('path')

function reconcileC8(root = path.join(process.cwd(), 'eval-results', 'p22c8')) {
  const attemptsDir = path.join(root, 'attempts')
  const files = fs.readdirSync(attemptsDir).filter((n) => n.endsWith('.json'))
  const rows = files.map((n) => JSON.parse(fs.readFileSync(path.join(attemptsDir, n), 'utf8')))
  const completed = rows.filter((r) => r.status === 'completed')
  const failed = rows.filter((r) => r.status === 'failed')
  const providerCompleted = completed.filter((r) => r.usedProvider)
  const persistFailedAfterCall = failed.filter((r) => /EPERM|rename/i.test(String(r.error || '')))
  let pin = 0
  let pout = 0
  for (const r of providerCompleted) {
    pin += Number(r.usage?.prompt_tokens || 0)
    pout += Number(r.usage?.completion_tokens || 0)
  }
  const usdAccounted = Math.round(((pin / 1e6) * 0.1 + (pout / 1e6) * 0.5) * 10000) / 10000
  const unaccountedProviderAttempts = persistFailedAfterCall.length
  return {
    completedJobs: completed.length,
    failedAttemptFiles: failed.length,
    accountedProviderCallsWithUsage: providerCompleted.length,
    persistFailuresLikelyAfterProvider: unaccountedProviderAttempts,
    estimatedTotalProviderAttempts: providerCompleted.length + unaccountedProviderAttempts,
    tokensAccounted: { prompt: pin, completion: pout, usd: usdAccounted },
    unaccountedTokens: 'unknown — persist failed before usage was written',
    copyFallbackAtomic: false,
    note:
      'C8 summary “54 provider calls” counts completed usedProvider receipts. The EPERM job issued a provider call whose usage was not persisted, then a new attempt completed. Persistence retry ≠ extra selector-label; it was an extra provider attempt without a usage receipt.',
    failedIds: persistFailedAfterCall.map((r) => r.attemptId),
    replayedPlannedId: persistFailedAfterCall.map((r) => r.plannedId),
  }
}

module.exports = { reconcileC8 }

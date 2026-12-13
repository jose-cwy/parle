/**
 * Isolated reproductions of memory lifecycle races. Does not change runtime.
 */

function persistSummaryIfCurrentModel({ startEnc, currentEnc, summaryPlain }) {
  if ((currentEnc || '') !== (startEnc || '')) return { wrote: false, reason: 'newer_summary' }
  if (!String(summaryPlain || '').trim()) return { wrote: false, reason: 'empty_summary' }
  return { wrote: true, reason: null }
}

function persistSummaryWithRev({ startRev, currentRev, summaryPlain }) {
  if (Number(startRev) !== Number(currentRev)) return { wrote: false, reason: 'stale_rev' }
  if (!String(summaryPlain || '').trim()) return { wrote: false, reason: 'empty_summary' }
  return { wrote: true, reason: null, nextRev: Number(currentRev) + 1 }
}

function clearSummary({ currentEnc, currentRev }) {
  return { currentEnc: null, currentRev: Number(currentRev || 0) + 1, cleared: currentEnc == null }
}

function saveLivingPayloadModel({ expectedAt, existingRow, existingAt, incomingFacts, currentFacts, currentDeleted }) {
  if (expectedAt && !existingRow) return { wrote: false, reason: 'reset' }
  const wrote = {
    facts: incomingFacts,
    deletedKeys: currentDeleted,
    overwrittenCurrentFacts: currentFacts,
  }
  return { wrote: true, reason: null, payload: wrote, casWouldReject: Boolean(existingRow && expectedAt && existingAt !== expectedAt) }
}

function saveLivingPayloadWithCas({ expectedAt, existingRow, existingAt, incomingFacts, currentFacts, currentDeleted }) {
  if (expectedAt && !existingRow) return { wrote: false, reason: 'reset' }
  if (existingRow && expectedAt && String(existingAt) !== String(expectedAt)) {
    return { wrote: false, reason: 'conflict', currentFacts }
  }
  return { wrote: true, payload: { facts: incomingFacts, deletedKeys: currentDeleted } }
}

function extractThenToggleModel({ startEnabled, endEnabled, startGen, endGen }) {
  const flagsOk = startEnabled && endEnabled
  const genOk = startGen === endGen
  return { wouldMergeToday: flagsOk, wouldMergeWithGeneration: flagsOk && genOk }
}

function conversationFingerprint({ lastMessageAt, messageCount, contentHash }) {
  return `${String(lastMessageAt || '')}|${Number(messageCount) || 0}|${String(contentHash || '')}`
}

function sameCountEditDetected({ before, after }) {
  const tsCountSame =
    String(before.lastMessageAt) === String(after.lastMessageAt) && Number(before.messageCount) === Number(after.messageCount)
  const hashChanged = String(before.contentHash) !== String(after.contentHash)
  return {
    timestampAndCountCatch: !tsCountSame,
    contentHashCatch: hashChanged,
    missedByTsAndCount: tsCountSame && hashChanged,
  }
}

module.exports = {
  persistSummaryIfCurrentModel,
  persistSummaryWithRev,
  clearSummary,
  saveLivingPayloadModel,
  saveLivingPayloadWithCas,
  extractThenToggleModel,
  conversationFingerprint,
  sameCountEditDetected,
}

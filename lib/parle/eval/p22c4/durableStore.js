const fs = require('fs')
const path = require('path')
const crypto = require('crypto')

function ensureDir(dir) {
  fs.mkdirSync(dir, { recursive: true })
}

function tryFsync(fd) {
  try {
    fs.fsyncSync(fd)
  } catch (error) {
    if (error && (error.code === 'EPERM' || error.code === 'EBADF')) return
    throw error
  }
}

function writeFsync(filePath, contents) {
  const tmp = `${filePath}.${process.pid}.tmp`
  const data = typeof contents === 'string' ? contents : JSON.stringify(contents, null, 2)
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, data)
    tryFsync(fd)
  } finally {
    fs.closeSync(fd)
  }
  let lastErr = null
  for (let i = 0; i < 6; i += 1) {
    try {
      fs.renameSync(tmp, filePath)
      return { atomic: true, copyFallback: false }
    } catch (error) {
      lastErr = error
      if (!error || (error.code !== 'EPERM' && error.code !== 'EACCES')) throw error
      const until = Date.now() + 40 * (i + 1)
      while (Date.now() < until) {
        /* OneDrive/Windows lock */
      }
    }
  }
  // Copy fallback is NOT atomic: dest can be truncated if the process dies mid-copy.
  fs.copyFileSync(tmp, filePath)
  try {
    fs.unlinkSync(tmp)
  } catch {
    /* leftover tmp is flagged by reconcile */
  }
  if (!fs.existsSync(filePath) && lastErr) throw lastErr
  return { atomic: false, copyFallback: true }
}

function appendFsync(filePath, line) {
  const fd = fs.openSync(filePath, 'a')
  try {
    fs.writeSync(fd, line.endsWith('\n') ? line : `${line}\n`)
    tryFsync(fd)
  } finally {
    fs.closeSync(fd)
  }
}

function newAttemptId(plannedId) {
  const rand = crypto.randomBytes(4).toString('hex')
  return `${plannedId}__${Date.now()}__${rand}`
}

function createRunStore(outDir) {
  const root = path.resolve(outDir)
  const attemptsDir = path.join(root, 'attempts')
  ensureDir(attemptsDir)
  const journalPath = path.join(root, 'journal.jsonl')
  const manifestPath = path.join(root, 'manifest.json')
  if (!fs.existsSync(journalPath)) fs.writeFileSync(journalPath, '')

  function persistAttempt(record) {
    const attemptId = record.attemptId
    if (!attemptId) throw new Error('attemptId required')
    const filePath = path.join(attemptsDir, `${attemptId}.json`)
    const write = writeFsync(filePath, record)
    appendFsync(
      journalPath,
      JSON.stringify({
        attemptId,
        plannedId: record.plannedId,
        status: record.status,
        atomic: write.atomic !== false,
        copyFallback: Boolean(write.copyFallback),
      }),
    )
    return filePath
  }

  function persistProviderReceipt(receipt) {
    appendFsync(
      journalPath,
      JSON.stringify({
        kind: 'provider_returned',
        callKind: receipt.kind || 'provider',
        attemptId: receipt.attemptId,
        plannedId: receipt.plannedId,
        usage: receipt.usage || null,
        latencyMs: receipt.latencyMs || null,
        at: new Date().toISOString(),
      }),
    )
  }

  function loadAttempts() {
    if (!fs.existsSync(attemptsDir)) return []
    return fs
      .readdirSync(attemptsDir)
      .filter((name) => name.endsWith('.json'))
      .map((name) => JSON.parse(fs.readFileSync(path.join(attemptsDir, name), 'utf8')))
  }

  function reconcile(plannedIds) {
    const attempts = loadAttempts()
    const byPlanned = new Map()
    for (const row of attempts) {
      const list = byPlanned.get(row.plannedId) || []
      list.push(row)
      byPlanned.set(row.plannedId, list)
    }
    const completed = []
    const missing = []
    const failed = []
    const replayed = []
    const interrupted = []
    for (const plannedId of plannedIds) {
      const rows = byPlanned.get(plannedId) || []
      if (!rows.length) missing.push(plannedId)
      for (const row of rows) {
        if (row.status === 'completed') completed.push(row)
        else if (row.status === 'failed') failed.push(row)
        else if (row.status === 'replayed') replayed.push(row)
        else if (row.status === 'interrupted') interrupted.push(row)
      }
    }
    const leftoverTmp = fs.readdirSync(attemptsDir).filter((name) => name.endsWith('.tmp'))
    return {
      planned: plannedIds.length,
      attemptFiles: attempts.length,
      completed: completed.length,
      failed: failed.length,
      replayed: replayed.length,
      interrupted: interrupted.length,
      missingPlannedIds: missing,
      leftoverTmp,
      integrityOk: missing.length === 0 && leftoverTmp.length === 0,
    }
  }

  function writeManifest(manifest) {
    writeFsync(manifestPath, manifest)
  }

  return {
    root,
    attemptsDir,
    journalPath,
    manifestPath,
    persistAttempt,
    persistProviderReceipt,
    loadAttempts,
    reconcile,
    writeManifest,
  }
}

module.exports = {
  writeFsync,
  appendFsync,
  newAttemptId,
  createRunStore,
}

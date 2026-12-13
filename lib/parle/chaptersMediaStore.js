const fs = require('fs')
const path = require('path')
const { encryptBytes, decryptBytes, assertEncryptionConfigured } = require('../security/encryption')

function mediaRoot() {
  if (process.env.CHAPTERS_MEDIA_ROOT) return process.env.CHAPTERS_MEDIA_ROOT
  if (process.env.NODE_ENV === 'production' && process.env.PARLE_SYNTHETIC_LOCAL !== '1') {
    const error = new Error('chapters_media_root_required')
    error.statusCode = 503
    throw error
  }
  return path.join(process.cwd(), 'data', 'chapters-media')
}

function objectKey(userId, chapterId) {
  return `${userId}/${chapterId}.enc`
}

function thumbKey(userId, chapterId) {
  return `${userId}/${chapterId}.thumb.enc`
}

function resolvePath(key) {
  const root = path.resolve(mediaRoot())
  const full = path.resolve(root, key)
  if (!full.startsWith(root + path.sep) && full !== root) {
    throw new Error('invalid_object_key')
  }
  return full
}

async function writeEncryptedObject(key, plainBuffer) {
  assertEncryptionConfigured()
  const filePath = resolvePath(key)
  await fs.promises.mkdir(path.dirname(filePath), { recursive: true })
  const tmp = `${filePath}.part`
  await fs.promises.writeFile(tmp, encryptBytes(plainBuffer))
  await fs.promises.rename(tmp, filePath)
  return key
}

async function putChapterObject(userId, chapterId, plainBuffer) {
  return writeEncryptedObject(objectKey(userId, chapterId), plainBuffer)
}

async function putChapterThumb(userId, chapterId, plainBuffer) {
  return writeEncryptedObject(thumbKey(userId, chapterId), plainBuffer)
}

async function getChapterObject(key) {
  assertEncryptionConfigured()
  const filePath = resolvePath(key)
  const stored = await fs.promises.readFile(filePath)
  return decryptBytes(stored)
}

async function probeChapterObject(key) {
  try {
    const stat = await fs.promises.stat(resolvePath(key))
    if (stat.isFile() && stat.size > 0) return { state: 'ok' }
    return { state: 'missing', confirmed: true }
  } catch (error) {
    if (error && error.code === 'ENOENT') return { state: 'missing', confirmed: true }
    return { state: 'unavailable', confirmed: false, code: error?.code || 'probe_failed' }
  }
}

async function chapterObjectExists(key) {
  const probe = await probeChapterObject(key)
  return probe.state === 'ok'
}

async function deleteChapterObject(key) {
  if (!key) return false
  const filePath = resolvePath(key)
  try {
    await fs.promises.unlink(filePath)
    return true
  } catch (error) {
    if (error && error.code === 'ENOENT') return true
    throw error
  }
}

async function deleteChapterObjectsForUser(userId) {
  const dir = resolvePath(String(userId))
  try {
    await fs.promises.rm(dir, { recursive: true, force: true })
    return true
  } catch (error) {
    if (error && error.code === 'ENOENT') return true
    throw error
  }
}

async function sweepAbandonedUploads({ maxAgeMs = 60 * 60 * 1000 } = {}) {
  const root = path.resolve(mediaRoot())
  let removed = 0
  async function walk(dir) {
    let entries
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
        continue
      }
      if (!entry.name.endsWith('.part')) continue
      const stat = await fs.promises.stat(full)
      if (Date.now() - stat.mtimeMs >= maxAgeMs) {
        await fs.promises.unlink(full).catch(() => {})
        removed += 1
      }
    }
  }
  await walk(root)
  return removed
}

async function sweepOrphanedObjects({ minAgeMs = 15 * 60 * 1000, knownKeys = new Set() } = {}) {
  const root = path.resolve(mediaRoot())
  let removed = 0
  async function walk(dir) {
    let entries
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true })
    } catch {
      return
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name)
      if (entry.isDirectory()) {
        await walk(full)
        continue
      }
      if (!entry.name.endsWith('.enc') || entry.name.endsWith('.part')) continue
      const rel = path.relative(root, full).split(path.sep).join('/')
      if (knownKeys.has(rel)) continue
      const stat = await fs.promises.stat(full)
      if (Date.now() - stat.mtimeMs < minAgeMs) continue
      await fs.promises.unlink(full).catch(() => {})
      removed += 1
    }
  }
  await walk(root)
  return removed
}

module.exports = {
  mediaRoot,
  objectKey,
  thumbKey,
  putChapterObject,
  putChapterThumb,
  getChapterObject,
  chapterObjectExists,
  probeChapterObject,
  deleteChapterObject,
  deleteChapterObjectsForUser,
  sweepAbandonedUploads,
  sweepOrphanedObjects,
}

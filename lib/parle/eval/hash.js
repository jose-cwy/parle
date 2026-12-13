const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { PROMPT_HASH_FILES } = require('./constants')

function sha256Text(text) {
  return crypto.createHash('sha256').update(String(text || ''), 'utf8').digest('hex')
}

function sha256File(absPath) {
  return sha256Text(fs.readFileSync(absPath))
}

function hashFileList(relPaths, rootDir) {
  const root = rootDir || path.join(__dirname, '..', '..', '..')
  const files = {}
  for (const rel of relPaths) {
    const abs = path.join(root, rel)
    files[rel] = fs.existsSync(abs) ? sha256File(abs) : null
  }
  return {
    files,
    combined: sha256Text(relPaths.map((rel) => `${rel}:${files[rel] || 'missing'}`).join('\n')),
  }
}

function hashPromptFiles(rootDir) {
  return hashFileList(PROMPT_HASH_FILES, rootDir)
}

function stableStringify(value) {
  if (value == null || typeof value !== 'object') return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`
  const keys = Object.keys(value).sort()
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k])}`).join(',')}}`
}

function hashJson(value) {
  return sha256Text(stableStringify(value))
}

module.exports = { sha256Text, sha256File, hashPromptFiles, hashFileList, hashJson, stableStringify }

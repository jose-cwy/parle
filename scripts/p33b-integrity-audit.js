#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { hashPromptFiles, sha256File } = require('../lib/parle/eval/hash')
const { PROMPT_HASH_FILES } = require('../lib/parle/eval/constants')
const { developmentPromptSha, APPROVED_CANDIDATE_SHA, PRODUCTION_PROMPT_SHA } = require('../lib/parle/devPrompt')

const CONVERSATIONAL = [
  'lib/parle/prompts.js',
  'lib/parle/chatComplete.js',
  'lib/parle/conversationComplete.js',
  'lib/parle/hiddenThink.js',
  'lib/parle/trustedPrompt.js',
  'lib/parle/replyQuality.js',
]
const MEMORY_PROCESSING = ['lib/parle/livingProfileCore.js', 'lib/parle/crossSessionMemory.js']
const SAFETY = ['lib/chatGuardrails.js', 'lib/chatSafety.js']

function combine(files, hashes) {
  const { sha256Text } = require('../lib/parle/eval/hash')
  return sha256Text(files.map((rel) => `${rel}:${hashes[rel] || 'missing'}`).join('\n'))
}

const hashed = hashPromptFiles(process.cwd())
const git = {}
for (const rel of PROMPT_HASH_FILES) {
  const diff = spawnSync('git', ['diff', '--stat', '--', rel], { encoding: 'utf8', cwd: process.cwd() })
  git[rel] = String(diff.stdout || '').trim() || 'clean vs HEAD'
}

const promptsSrc = fs.readFileSync(path.join(process.cwd(), 'lib/parle/prompts.js'), 'utf8')
const livingSrc = fs.readFileSync(path.join(process.cwd(), 'lib/parle/livingProfile.js'), 'utf8')
const extractMatch = livingSrc.match(/const EXTRACT_PROMPT = `([\s\S]*?)`/)
const summaryMatch = promptsSrc.match(/const SESSION_SUMMARY_PROMPT = `([\s\S]*?)`/)

const out = {
  historicalProductionCombined: PRODUCTION_PROMPT_SHA,
  workingCombined: hashed.combined,
  developmentOverlay: 'p22c-0.5',
  developmentSha: developmentPromptSha(),
  approvedCandidateSha: APPROVED_CANDIDATE_SHA,
  files: hashed.files,
  gitVsHead: git,
  proposed: {
    conversationalCombined: combine(CONVERSATIONAL, hashed.files),
    memoryProcessingCombined: combine(MEMORY_PROCESSING, hashed.files),
    safetyCombined: combine(SAFETY, hashed.files),
    conversationalFiles: CONVERSATIONAL,
    memoryProcessingFiles: MEMORY_PROCESSING,
    safetyFiles: SAFETY,
  },
  extractPromptSha: extractMatch ? sha256File : null,
}

const { sha256Text } = require('../lib/parle/eval/hash')
out.extractPromptSha = extractMatch ? sha256Text(extractMatch[1]) : null
out.sessionSummaryPromptSha = summaryMatch ? sha256Text(summaryMatch[1]) : null
out.promptsJsHasToldAround = /told-around|WHEN SOMEONE ELSE SPOKE FIRST/.test(promptsSrc)
out.promptsJsHasEarlyEstablish = /Early: establish what happened/.test(promptsSrc)

const dest = path.join(process.cwd(), 'eval-results', 'p33b', 'integrity-audit.json')
fs.mkdirSync(path.dirname(dest), { recursive: true })
fs.writeFileSync(dest, JSON.stringify(out, null, 2))
console.log(JSON.stringify(out, null, 2))

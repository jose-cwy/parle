#!/usr/bin/env node
/**
 * Isolated Next + synthetic Postgres for P3.8b HTTP memory verification.
 * Injects the dedicated eval key without printing it. Never uses Neon.
 */
const fs = require('fs')
const path = require('path')
const { spawn } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { parseEvalConfig } = require('../lib/parle/eval/budget')

loadEnvLocal()

const ROOT = path.join(__dirname, '..')
const EVAL_CONFIG = path.join(ROOT, 'eval.local.json')
const raw = JSON.parse(fs.readFileSync(EVAL_CONFIG, 'utf8'))
if (raw.loadDotenv || raw.useProductionEnv) throw new Error('EVAL_CONFIG_UNSAFE')
const config = parseEvalConfig(raw)
if (!config.apiKey || /REPLACE-WITH-DEDICATED/i.test(config.apiKey)) {
  throw new Error('Dedicated eval apiKey is required')
}

const PORT = String(process.env.P1_HTTP_PORT || 3205)
const distDir = process.env.NEXT_DIST_DIR || '.cache/p38b-http'
const persistRoot = process.env.P1_SYNTH_PERSIST_ROOT || path.join(ROOT, 'eval-results', 'p38b-http-cluster')
const mediaRoot = process.env.CHAPTERS_MEDIA_ROOT || path.join(persistRoot, 'chapters-media')
const runtimeMeta =
  process.env.PARLE_WRITE_RUNTIME_META || path.join(ROOT, 'eval-results', 'p38b-live', 'http-runtime.json')
const ledgerPath = process.env.PARLE_P38B_LEDGER_PATH || path.join(ROOT, 'eval-results', 'p38b-live', 'ledger.jsonl')
const extractLog = process.env.PARLE_P38B_EXTRACT_LOG || path.join(ROOT, 'eval-results', 'p38b-live', 'extract.jsonl')
const contextLog = process.env.PARLE_P38B_CONTEXT_LOG || path.join(ROOT, 'eval-results', 'p38b-live', 'context.jsonl')

fs.mkdirSync(path.dirname(runtimeMeta), { recursive: true })
fs.mkdirSync(mediaRoot, { recursive: true })
fs.mkdirSync(path.join(ROOT, distDir), { recursive: true })

const env = {
  ...process.env,
  OPENAI_API_KEY: config.apiKey,
  OPENAI_MODEL: 'gpt-6-luna',
  PARLE_CONSERVATIVE_EXTRACT_MODEL: 'gpt-4o-mini',
  PARLE_RELATIONSHIP_LEARNING: '1',
  PARLE_HIDDEN_THINK: 'off',
  PARLE_SESSION_SUMMARY_GENERATE: 'off',
  PARLE_SESSION_SUMMARY_INJECT: 'off',
  PARLE_SESSION_END_STUB: '0',
  P1_HTTP_PORT: PORT,
  NEXT_DIST_DIR: distDir,
  P1_SYNTH_PERSIST_ROOT: persistRoot,
  CHAPTERS_MEDIA_ROOT: mediaRoot,
  PARLE_WRITE_RUNTIME_META: runtimeMeta,
  PARLE_P38B_LEDGER_PATH: ledgerPath,
  PARLE_P38B_MAX_CALLS: process.env.PARLE_P38B_MAX_CALLS || '25',
  PARLE_P38B_MAX_USD: process.env.PARLE_P38B_MAX_USD || '1',
  PARLE_P38B_EXTRACT_LOG: extractLog,
  PARLE_P38B_CONTEXT_LOG: contextLog,
  PARLE_SYNTHETIC_LOCAL: '1',
}
delete env.DATABASE_URL
delete env.REHEARSAL_DATABASE_URL
delete env.PARLE_V2_TEST_STUB

const child = spawn(process.execPath, [path.join('scripts', 'p1-dev-serve.js')], {
  cwd: ROOT,
  env,
  stdio: 'inherit',
})
child.on('exit', (code) => process.exit(code || 0))
process.on('SIGINT', () => child.kill('SIGINT'))
process.on('SIGTERM', () => child.kill('SIGTERM'))

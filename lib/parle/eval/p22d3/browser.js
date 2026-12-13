const { spawn } = require('child_process')
const fs = require('fs')
const path = require('path')
const { withServer } = require('../p22d/serve')
const { parseEvalConfig } = require('../budget')

function loadEvalKey(evalConfig) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(evalConfig), 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw).apiKey
}

function runCmd(command, args, envExtra = {}) {
  return new Promise((resolve) => {
    const child = spawn(command, args, {
      cwd: process.cwd(),
      env: { ...process.env, ...envExtra },
      shell: command === 'npx',
    })
    let out = ''
    child.stdout.on('data', (b) => {
      out += b.toString()
    })
    child.stderr.on('data', (b) => {
      out += b.toString()
    })
    child.on('close', (code) => resolve({ code, out: out.slice(-16000) }))
  })
}

async function withEvalServer(fn, { port = 3066, distDir = '.cache/p22d3-a' } = {}) {
  const evalConfig = path.join(process.cwd(), 'eval.local.json')
  const apiKey = loadEvalKey(evalConfig)
  const metaPath = path.join(process.cwd(), 'eval-results', 'p22d3', 'runtime-meta.json')
  fs.mkdirSync(path.dirname(metaPath), { recursive: true })
  return withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      NEXT_DIST_DIR: distDir,
    },
    fn: async ({ origin, meta }) => fn({ origin, meta }),
  })
}

async function runAuthConsecutive() {
  return withEvalServer(
    async ({ origin }) => {
      const runs = []
      for (let i = 1; i <= 3; i += 1) {
        const result = await runCmd(
          'npx',
          [
            'playwright',
            'test',
            'tests/e2e/p14-stream-retry.spec.js',
            '--project=chromium',
            '--grep',
            'authenticated Luna send',
          ],
          { PLAYWRIGHT_BASE_URL: origin },
        )
        runs.push({ i, ok: result.code === 0, code: result.code, tail: result.out.slice(-2500) })
        if (result.code !== 0) return { ok: false, runs }
      }
      return { ok: runs.every((r) => r.ok), runs }
    },
    { distDir: '.cache/p22d3-auth' },
  )
}

async function runP14Suite() {
  return withEvalServer(
    async ({ origin }) => {
      const result = await runCmd(
        'npx',
        ['playwright', 'test', 'tests/e2e/p14-stream-retry.spec.js', '--project=chromium'],
        { PLAYWRIGHT_BASE_URL: origin },
      )
      return { ok: result.code === 0, code: result.code, tail: result.out.slice(-4000) }
    },
    { port: 3067, distDir: '.cache/p22d3-p14' },
  )
}

module.exports = { runAuthConsecutive, runP14Suite, withEvalServer, runCmd, loadEvalKey }

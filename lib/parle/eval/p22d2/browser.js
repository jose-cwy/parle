const { spawn } = require('child_process')
const path = require('path')
const fs = require('fs')
const { withServer } = require('../p22d/serve')

const PLAYWRIGHT_SPECS = [
  'tests/e2e/p12b-guest-persistence.spec.js',
  'tests/e2e/p13-guest-migration.spec.js',
  'tests/e2e/p13b-guest-import-gate.spec.js',
  'tests/e2e/p14-stream-retry.spec.js',
]

const UNIT_SPECS = ['tests/unit/guestLocalStore.test.js', 'tests/unit/p14cIdempotency.int.test.js', 'tests/unit/chatArchives.test.js']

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
    child.on('close', (code) => resolve({ code, out: out.slice(-12000) }))
  })
}

async function runBrowserRegression() {
  const port = Number(process.env.P22D2_HTTP_PORT || 3065)
  const metaPath = path.join(process.cwd(), 'eval-results', 'p22d2', 'runtime-meta.json')
  fs.mkdirSync(path.dirname(metaPath), { recursive: true })
  if (fs.existsSync(metaPath)) fs.unlinkSync(metaPath)
  const unit = await runCmd(process.execPath, ['--test', ...UNIT_SPECS])
  const playwright = await withServer({
    port,
    metaPath,
    envExtra: {
      NODE_ENV: 'development',
      NEXT_DIST_DIR: '.cache/p22d2-browser',
    },
    fn: async ({ origin }) =>
      runCmd('npx', ['playwright', 'test', ...PLAYWRIGHT_SPECS, '--project=chromium'], {
        PLAYWRIGHT_BASE_URL: origin,
      }),
  })
  return {
    unit: { code: unit.code, ok: unit.code === 0, tail: unit.out.slice(-4000) },
    playwright: { code: playwright.code, ok: playwright.code === 0, tail: playwright.out.slice(-6000) },
    specs: PLAYWRIGHT_SPECS,
    unitSpecs: UNIT_SPECS,
    notes:
      'Guest IndexedDB suites mock guest-send and inspect __parleGuestLocalStore; they do not treat anonymous_messages as persistence evidence.',
  }
}

module.exports = { runBrowserRegression, PLAYWRIGHT_SPECS, UNIT_SPECS }

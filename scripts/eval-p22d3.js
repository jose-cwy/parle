#!/usr/bin/env node
/**
 * P2.2-D3 promotion. Dedicated eval.local.json only.
 *   node scripts/eval-p22d3.js
 *   node scripts/eval-p22d3.js --browser-auth
 *   node scripts/eval-p22d3.js --browser-p14
 *   node scripts/eval-p22d3.js --execute --eval-config=eval.local.json
 */
const fs = require('fs')
const path = require('path')
const { buildInventory } = require('../lib/parle/eval/p22d3/plan')
const { runAuthConsecutive, runP14Suite, withEvalServer, runCmd } = require('../lib/parle/eval/p22d3/browser')
const { runHttpVerification, httpPassed } = require('../lib/parle/eval/p22d3/http')
const { runSmoke } = require('../lib/parle/eval/p22d3/smoke')

async function main() {
  const inventory = buildInventory()
  if (process.argv.includes('--browser-auth')) {
    const browser = await runAuthConsecutive()
    console.log(JSON.stringify({ inventory: { planned: inventory.planned, estimatedUsd: inventory.estimatedUsd }, browser }, null, 2))
    if (!browser.ok) process.exit(1)
    return
  }
  if (process.argv.includes('--browser-p14')) {
    const suite = await runP14Suite()
    console.log(JSON.stringify({ suite: { ok: suite.ok, code: suite.code, tail: suite.tail } }, null, 2))
    if (!suite.ok) process.exit(1)
    return
  }
  if (!process.argv.includes('--execute')) {
    console.log(JSON.stringify({ dryRun: true, inventory }, null, 2))
    return
  }
  const evalConfig = (process.argv.find((a) => a.startsWith('--eval-config=')) || '').slice('--eval-config='.length) ||
    path.join(process.cwd(), 'eval.local.json')
  const outDir = path.join(process.cwd(), 'eval-results', 'p22d3')
  fs.mkdirSync(outDir, { recursive: true })
  fs.writeFileSync(path.join(outDir, 'progress.txt'), `execute-start ${new Date().toISOString()}\n`)

  const http = await runHttpVerification()
  fs.appendFileSync(path.join(outDir, 'progress.txt'), `http-done ok=${httpPassed(http)} ${new Date().toISOString()}\n`)
  const httpOk = httpPassed(http)
  if (!httpOk) {
    const summary = { verdict: 'NEEDS WORK', reason: 'HTTP integration failed; development overlay files were not reverted automatically — restore p22c-0.4 if this process mutated them after promotion.', httpOk }
    fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ summary, http }, null, 2))
    console.log(JSON.stringify(summary, null, 2))
    process.exit(1)
  }

  const postBrowser = await withEvalServer(
    async ({ origin }) => {
      const idb = await runCmd(
        'npx',
        ['playwright', 'test', 'tests/e2e/p12b-guest-persistence.spec.js', '--project=chromium'],
        { PLAYWRIGHT_BASE_URL: origin },
      )
      const auth = await runCmd(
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
      return {
        idb: { ok: idb.code === 0, tail: idb.out.slice(-2000) },
        auth: { ok: auth.code === 0, tail: auth.out.slice(-1500) },
      }
    },
    { port: 3189, distDir: '.cache/p22d3-post' },
  )

  const remaining = Math.max(1, inventory.maxAttempts - (http.p22c05.providerCalls || 7) - 8)
  const smoke = await runSmoke({ evalConfig, outDir, remainingCalls: remaining })

  const verdict =
    httpOk && postBrowser.idb.ok && postBrowser.auth.ok && smoke.summary.gates.pass
      ? 'PASS — p22c-0.5 is development overlay; production unchanged; independent human validation outstanding; Phase 3 not started'
      : 'NEEDS WORK'

  const summary = {
    task: 'p22d3',
    verdict,
    httpOk,
    postBrowser,
    smokeGates: smoke.summary.gates,
    spend: {
      httpProvider: http.p22c05.providerCalls,
      smoke: smoke.spend,
    },
    inventory,
  }
  fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify(summary, null, 2))
  console.log(JSON.stringify(summary, null, 2))
  if (verdict.startsWith('NEEDS WORK')) process.exit(1)
}

main().catch((err) => {
  try {
    fs.appendFileSync(
      path.join(process.cwd(), 'eval-results', 'p22d3', 'error.txt'),
      `${new Date().toISOString()} ${String(err.message || err).slice(0, 2000)}\n`,
    )
  } catch {
    /* ignore */
  }
  console.error(String(err.message || err).slice(0, 1200))
  process.exit(1)
})

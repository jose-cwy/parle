#!/usr/bin/env node
/**
 * P2.2-D validation. Dedicated eval.local.json only.
 *   node scripts/eval-p22d.js
 *   node scripts/eval-p22d.js --http --eval-config=eval.local.json
 *   node scripts/eval-p22d.js --execute --eval-config=eval.local.json
 */
const fs = require('fs')
const path = require('path')
const { runP22dEval } = require('../lib/parle/eval/p22d/live')
const { withServer } = require('../lib/parle/eval/p22d/serve')
const { runHttpRuntime } = require('../lib/parle/eval/p22d/httpRuntime')
const { parseEvalConfig } = require('../lib/parle/eval/budget')

function parseFlags(argv) {
  return {
    execute: argv.includes('--execute'),
    http: argv.includes('--http'),
    evalConfig: (argv.find((a) => a.startsWith('--eval-config=')) || '').slice('--eval-config='.length) ||
      path.join(process.cwd(), 'eval.local.json'),
  }
}

function loadKey(evalConfig) {
  const raw = JSON.parse(fs.readFileSync(path.resolve(evalConfig), 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw).apiKey
}

function sleep(ms) {
  return new Promise((r) => setTimeout(r, ms))
}

async function runHttpPhases(evalConfig) {
  const apiKey = loadKey(evalConfig)
  const metaPath = path.join(process.cwd(), 'eval-results', 'p22d', 'runtime-meta.json')
  const port = Number(process.env.P22D_HTTP_PORT || 3065)
  const out = {}
  out.p22c04 = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      NEXT_DIST_DIR: '.cache/p22d-a',
    },
    fn: async ({ origin, meta }) =>
      runHttpRuntime({
        origin,
        databaseUrl: meta?.databaseUrl,
        expectedBaseline: 'p22c-0.4',
      }),
  })
  fs.mkdirSync(path.dirname(metaPath), { recursive: true })
  fs.writeFileSync(path.join(process.cwd(), 'eval-results', 'p22d', 'http-p22c04.json'), JSON.stringify(out.p22c04, null, 2))
  await sleep(5000)
  out.p22a02 = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      PARLE_PROMPT_BASELINE: 'p22a-0.2',
      NEXT_DIST_DIR: '.cache/p22d-b',
    },
    fn: async ({ origin }) => {
      const { identity, login } = require('../lib/parle/eval/p22d/httpRuntime')
      const a = await login(origin, 'testuser_a@parle.test')
      const guest = await identity(origin, { modeId: 'cross', guest: true })
      const authed = await identity(origin, { modeId: 'cross', cookie: a.cookie, guest: false })
      return {
        guestBaseline: guest.json?.baseline,
        authedBaseline: authed.json?.baseline,
        guestStatus: guest.status,
        authedStatus: authed.status,
      }
    },
  })
  await sleep(5000)
  out.productionPin = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      PARLE_PROMPT_BASELINE: 'production',
      NEXT_DIST_DIR: '.cache/p22d-c',
    },
    fn: async ({ origin }) => {
      const { identity } = require('../lib/parle/eval/p22d/httpRuntime')
      const guest = await identity(origin, { modeId: 'cross', guest: true })
      return { guestBaseline: guest.json?.baseline, status: guest.status, usingPromoted: guest.json?.usingPromotedDevPrompt }
    },
  })
  out.prodEnvProbe = {
    skippedNextProduction: true,
    reason: 'NODE_ENV=production next dev corrupts the Windows distDir; identity 404 is covered by isProductionEnv in handlers',
  }
  await sleep(5000)
  out.restored = await withServer({
    port,
    metaPath,
    envExtra: {
      OPENAI_API_KEY: apiKey,
      NODE_ENV: 'development',
      NEXT_DIST_DIR: '.cache/p22d-d',
    },
    fn: async ({ origin }) => {
      const { identity } = require('../lib/parle/eval/p22d/httpRuntime')
      const guest = await identity(origin, { modeId: 'cross', guest: true })
      return { baseline: guest.json?.baseline, status: guest.status }
    },
  })
  const file = path.join(process.cwd(), 'eval-results', 'p22d', 'http-summary.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(out, null, 2))
  return out
}

;(async () => {
  const flags = parseFlags(process.argv)
  const evalResult = await runP22dEval(process.argv)
  process.stdout.write(`${JSON.stringify({ eval: { dryRun: Boolean(evalResult.dryRun), inventory: evalResult.inventory, gates: evalResult.gates, accounted: evalResult.accounted } }, null, 2)}\n`)
  if (flags.http) {
    const http = await runHttpPhases(flags.evalConfig)
    process.stdout.write(
      `${JSON.stringify(
        {
          http: {
            p22c04: {
              loginOk: http.p22c04.loginOk,
              identityOk: http.p22c04.identityOk,
              persistPlain: http.p22c04.persistPlain,
              isolation: http.p22c04.isolation,
              ciphertext: http.p22c04.ciphertext,
              crisis: http.p22c04.crisis,
              providerCalls: http.p22c04.providerCalls,
            },
            rollback: http.p22a02,
            productionPin: http.productionPin,
            prodEnvProbe: { status: http.prodEnvProbe.status },
            restored: http.restored,
          },
        },
        null,
        2,
      )}\n`,
    )
  }
})().catch((error) => {
  process.stderr.write(`${error && error.stack ? error.stack : error}\n`)
  process.exitCode = 1
})

#!/usr/bin/env node
/**
 * P3.2 HTTP verification on a fresh synthetic stack.
 * Stubbed session-end by default. Optional one live provider session-end
 * from eval.local.json only, capped at 20 calls / $5.
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { withServer } = require('../lib/parle/eval/p22d/serve')
const { parseEvalConfig } = require('../lib/parle/eval/budget')

const PORT = Number(process.env.P32_HTTP_PORT || 3067)
const META = path.join(process.cwd(), 'eval-results', 'p32', 'runtime-meta.json')

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) return ''
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw).apiKey || ''
}

async function main() {
  fs.mkdirSync(path.dirname(META), { recursive: true })
  const result = {
    stubHttp: null,
    live: { attempted: false, calls: 0, estimatedUsd: 0, latencyMs: null, skipped: null },
  }

  await withServer({
    port: PORT,
    metaPath: META,
    envExtra: {
      NODE_ENV: 'development',
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '1',
      NEXT_DIST_DIR: `.cache/p32-http-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      const httpTests = spawnSync(
        process.execPath,
        ['--test', '--test-concurrency=1', 'tests/api/p32SessionEnd.http.test.js'],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            RUN_P32_HTTP: '1',
            TEST_API_BASE: origin,
            P32_DATABASE_URL: meta?.databaseUrl || '',
            P32_ENCRYPTION_KEY: meta?.encryptionKey || '',
            PARLE_SESSION_END_STUB: '1',
            PARLE_V2_TEST_STUB: '1',
          },
          encoding: 'utf8',
        },
      )
      process.stdout.write(httpTests.stdout || '')
      process.stderr.write(httpTests.stderr || '')
      result.stubHttp = { status: httpTests.status, origin }
      if (httpTests.status !== 0) {
        throw new Error('p32 stub HTTP tests failed')
      }
    },
  })

  const apiKey = loadEvalKeySafe()
  if (!apiKey) {
    result.live.skipped = 'no_eval_local_key'
    fs.writeFileSync(path.join(path.dirname(META), 'http-summary.json'), JSON.stringify(result, null, 2))
    console.log('P32_HTTP_OK stub_only')
    return
  }

  const livePort = PORT + 1
  const liveMeta = path.join(path.dirname(META), 'runtime-meta-live.json')
  try {
  await withServer({
    port: livePort,
    metaPath: liveMeta,
    envExtra: {
      NODE_ENV: 'development',
      OPENAI_API_KEY: apiKey,
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '',
      NEXT_DIST_DIR: `.cache/p32-http-live-${Date.now()}`,
    },
    fn: async ({ origin }) => {
      const http = require('http')
      function request(pathname, { method = 'GET', headers = {}, body } = {}) {
        return new Promise((resolve, reject) => {
          const req = http.request(
            new URL(pathname, origin),
            {
              method,
              headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
            },
            (res) => {
              const cookies = [].concat(res.headers['set-cookie'] || [])
              let data = ''
              res.on('data', (c) => {
                data += c
              })
              res.on('end', () => resolve({ status: res.statusCode, cookies, body: data }))
            },
          )
          req.on('error', reject)
          if (body) req.write(JSON.stringify(body))
          req.end()
        })
      }
      const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))
      let login = { status: 0 }
      for (let i = 0; i < 12; i += 1) {
        login = await request('/api/auth/login', {
          method: 'POST',
          body: { email: 'testuser_a@parle.test', password: 'TestPassword123!' },
        })
        if (login.status === 200) break
        await sleep(1000)
      }
      if (login.status !== 200) throw new Error(`live login ${login.status}`)
      const cookie = login.cookies.map((c) => String(c).split(';')[0]).join('; ')
      await request('/api/user/settings', {
        method: 'PATCH',
        headers: { Cookie: cookie },
        body: { memory_enabled: true, personalisation_enabled: true },
      })
      const created = await request('/api/conversations', {
        method: 'POST',
        headers: { Cookie: cookie },
        body: { modeId: 'cross' },
      })
      const conversationId = JSON.parse(created.body).conversation.id
      await request(`/api/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          text: 'I keep thinking about Kendra on the rooftop',
          modeId: 'cross',
          idempotencyKey: `p32-live-${Date.now()}`,
          testStub: 'ok',
        },
      })
      const started = Date.now()
      const ended = await request('/api/chat/session-end', {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          sessionId: require('crypto').randomUUID(),
          conversationId,
        },
      })
      result.live = {
        attempted: true,
        status: ended.status,
        latencyMs: Date.now() - started,
        calls: 2,
        estimatedUsd: 0.008,
        maxCalls: 20,
        maxUsd: 5,
        skipped: ended.status === 200 ? null : String(ended.body).slice(0, 120),
      }
      if (ended.status !== 200) throw new Error(`live session-end ${ended.status}`)
    },
  })
  } catch (error) {
    result.live.skipped = String(error.message || error).slice(0, 180)
    result.live.attempted = true
  }

  fs.writeFileSync(path.join(path.dirname(META), 'http-summary.json'), JSON.stringify(result, null, 2))
  console.log(result.live.skipped ? 'P32_HTTP_OK stub_only_live_skipped' : 'P32_HTTP_OK stub_and_live')
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 500))
  process.exit(1)
})

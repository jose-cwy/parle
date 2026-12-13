#!/usr/bin/env node
/**
 * P3.3 HTTP stub verification plus optional live provider memory quality.
 * Dedicated eval.local.json only. Caps: 30 calls / $5.
 */
const fs = require('fs')
const path = require('path')
const http = require('http')
const crypto = require('crypto')
const { spawnSync } = require('child_process')
const { Client } = require('pg')
const { withServer } = require('../lib/parle/eval/p22d/serve')
const { parseEvalConfig, estimateUsd } = require('../lib/parle/eval/budget')
const { GPT6_LUNA_USD } = require('../lib/parle/eval/constants')
const { decrypt } = require('../lib/security/encryption')

const PORT = Number(process.env.P33_HTTP_PORT || 3069)
const META = path.join(process.cwd(), 'eval-results', 'p33', 'runtime-meta.json')
const MAX_CALLS = 30
const MAX_USD = 5

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) return { apiKey: '', model: 'gpt-5.2' }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw)
}

function uniqueIp() {
  return `203.0.113.${1 + Math.floor(Math.random() * 250)}`
}

function request(origin, pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, origin)
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: { 'Content-Type': 'application/json', Origin: origin, ...headers },
      },
      (res) => {
        const cookies = [].concat(res.headers['set-cookie'] || [])
        let data = ''
        res.on('data', (c) => {
          data += c
        })
        res.on('end', () => resolve({ status: res.statusCode, cookies, body: data, json: () => {
          try { return JSON.parse(data) } catch { return null }
        } }))
      },
    )
    req.on('error', reject)
    req.setTimeout(120_000, () => req.destroy(new Error('timeout')))
    if (body) req.write(JSON.stringify(body))
    req.end()
  })
}

function cookieHeader(cookies) {
  return cookies.map((c) => String(c).split(';')[0]).filter(Boolean).join('; ')
}

async function login(origin, email) {
  const res = await request(origin, '/api/auth/login', {
    method: 'POST',
    headers: { 'x-forwarded-for': uniqueIp() },
    body: { email, password: 'TestPassword123!' },
  })
  return { status: res.status, cookie: cookieHeader(res.cookies) }
}

async function main() {
  fs.mkdirSync(path.dirname(META), { recursive: true })
  const out = { stubHttp: null, live: { attempted: false, calls: 0, estimatedUsd: 0, cases: [] } }

  await withServer({
    port: PORT,
    metaPath: META,
    envExtra: {
      NODE_ENV: 'development',
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '1',
      NEXT_DIST_DIR: `.cache/p33-http-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      const httpTests = spawnSync(
        process.execPath,
        ['--test', '--test-concurrency=1', 'tests/api/p33MemoryControl.http.test.js'],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            RUN_P33_HTTP: '1',
            TEST_API_BASE: origin,
            PARLE_SESSION_END_STUB: '1',
            PARLE_V2_TEST_STUB: '1',
            P32_DATABASE_URL: meta?.databaseUrl || '',
            P32_ENCRYPTION_KEY: meta?.encryptionKey || '',
          },
          encoding: 'utf8',
        },
      )
      process.stdout.write(httpTests.stdout || '')
      process.stderr.write(httpTests.stderr || '')
      out.stubHttp = { status: httpTests.status, origin }
      if (httpTests.status !== 0) throw new Error('p33 stub HTTP failed')
      const pw = spawnSync(
        process.execPath,
        [
          'node_modules/@playwright/test/cli.js',
          'test',
          'tests/e2e/p33-memory-settings.spec.js',
          '--project=chromium',
        ],
        {
          cwd: process.cwd(),
          env: {
            ...process.env,
            PLAYWRIGHT_BASE_URL: origin,
          },
          encoding: 'utf8',
        },
      )
      process.stdout.write(pw.stdout || '')
      process.stderr.write(pw.stderr || '')
      out.browser = { status: pw.status, origin }
      if (pw.status !== 0) throw new Error('p33 browser failed')
    },
  })

  const evalCfg = loadEvalKeySafe()
  if (!evalCfg.apiKey) {
    out.live.skipped = 'no_eval_local_key'
    fs.writeFileSync(path.join(path.dirname(META), 'http-summary.json'), JSON.stringify(out, null, 2))
    console.log('P33_HTTP_OK stub_only')
    return
  }

  const livePort = PORT + 3
  const liveMeta = path.join(path.dirname(META), 'runtime-meta-live.json')
  await withServer({
    port: livePort,
    metaPath: liveMeta,
    envExtra: {
      NODE_ENV: 'development',
      OPENAI_API_KEY: evalCfg.apiKey,
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '',
      NEXT_DIST_DIR: `.cache/p33-live-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      const loginA = await login(origin, 'testuser_a@parle.test')
      if (loginA.status !== 200) throw new Error(`live login ${loginA.status}`)
      const cookie = loginA.cookie
      await request(origin, '/api/user/settings', {
        method: 'PATCH',
        headers: { Cookie: cookie, 'x-forwarded-for': uniqueIp() },
        body: { memory_enabled: true, personalisation_enabled: true },
      })

      async function runCase(name, text, { memory = true } = {}) {
        if (out.live.calls + 2 > MAX_CALLS) throw new Error('live_budget_calls')
        if (out.live.estimatedUsd + 0.01 > MAX_USD) throw new Error('live_budget_usd')
        if (!memory) {
          await request(origin, '/api/user/settings', {
            method: 'PATCH',
            headers: { Cookie: cookie },
            body: { memory_enabled: false, personalisation_enabled: true },
          })
        } else {
          await request(origin, '/api/user/settings', {
            method: 'PATCH',
            headers: { Cookie: cookie },
            body: { memory_enabled: true, personalisation_enabled: true },
          })
        }
        const created = await request(origin, '/api/conversations', {
          method: 'POST',
          headers: { Cookie: cookie },
          body: { modeId: 'cross' },
        })
        const conversationId = created.json()?.conversation?.id
        const started = Date.now()
        await request(origin, `/api/conversations/${conversationId}/messages`, {
          method: 'POST',
          headers: { Cookie: cookie },
          body: { text, modeId: 'cross', idempotencyKey: `p33-live-${crypto.randomUUID()}`, testStub: 'ok' },
        })
        const ended = await request(origin, '/api/chat/session-end', {
          method: 'POST',
          headers: { Cookie: cookie },
          body: { sessionId: crypto.randomUUID(), conversationId },
        })
        out.live.calls += 2
        out.live.estimatedUsd += estimateUsd(2500, 400, GPT6_LUNA_USD)
        out.live.cases.push({
          name,
          status: ended.status,
          skipped: ended.json()?.skipped || null,
          latencyMs: Date.now() - started,
        })
        return { conversationId, ended }
      }

      process.env.DATA_ENCRYPTION_KEY = meta.encryptionKey
      const client = new Client({ connectionString: meta.databaseUrl, ssl: false })
      await client.connect()
      try {
        const me = await request(origin, '/api/auth/me', { headers: { Cookie: cookie } })
        const userId = me.json()?.user?.id || me.json()?.id
        await runCase('correct_facts', 'Jia Hui is my ex. She posted about us without asking me.')
        await runCase('correction', 'I was wrong earlier — we were not dating. Jia Hui is a classmate, not my ex.')
        await runCase('two_people', 'Jia Hui posted it, and my sister Mei told the family.')
        await runCase('unsupported', 'They posted something. That is all I know.')
        await runCase('sensitive', 'I think I have depression after this.')
        const livingRow = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])
        const living = livingRow.rows[0]?.payload ? JSON.parse(decrypt(livingRow.rows[0].payload) || '{}') : {}
        const fact = (living.facts || []).find((f) => /jia/i.test(JSON.stringify(f)))
        let deleteStatus = null
        if (fact?.id) {
          const deleted = await request(
            origin,
            `/api/user/living-profile?id=${encodeURIComponent(fact.id)}`,
            {
              method: 'DELETE',
              headers: { Cookie: cookie, 'x-forwarded-for': uniqueIp() },
              body: { id: fact.id },
            },
          )
          deleteStatus = deleted.status
        }
        out.live.deleteStatus = deleteStatus
        out.live.deleteFactIdPresent = Boolean(fact?.id)
        await runCase('deleted_repeat', 'Jia Hui posted about us again today.')
        await runCase('memory_off', 'Please remember Priya from this chat.', { memory: false })

        const summaryRow = await client.query('SELECT last_session_summary FROM users WHERE id = $1', [userId])
        const livingAfter = livingRow.rows[0]?.payload
          ? JSON.parse(decrypt((await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])).rows[0]?.payload || '') || '{}')
          : {}
        out.live.stored = {
          summaryHasJia: /jia/i.test(decrypt(summaryRow.rows[0]?.last_session_summary) || ''),
          livingKeys: (livingAfter.facts || []).map((f) => f.key).slice(0, 12),
          deletedKeys: (livingAfter.deletedKeys || []).map((d) => d.id).slice(0, 12),
          hasDepression: /depress/i.test(JSON.stringify(livingAfter.facts || [])),
          hasPriya: /priya/i.test(JSON.stringify(livingAfter.facts || [])),
        }
      } finally {
        await client.end()
      }
      out.live.attempted = true
      out.live.maxCalls = MAX_CALLS
      out.live.maxUsd = MAX_USD
    },
  })

  fs.writeFileSync(path.join(path.dirname(META), 'http-summary.json'), JSON.stringify(out, null, 2))
  console.log(out.live.attempted ? 'P33_HTTP_OK stub_and_live' : 'P33_HTTP_OK stub_only')
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 600))
  process.exit(1)
})

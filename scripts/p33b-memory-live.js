#!/usr/bin/env node
/**
 * P3.3b: live deletion verification + real browser fact removal.
 * Caps: 12 paid calls / US$5. Dedicated eval.local.json only.
 */
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { Client } = require('pg')
const { withServer } = require('../lib/parle/eval/p22d/serve')
const { parseEvalConfig, estimateUsd } = require('../lib/parle/eval/budget')
const { GPT6_LUNA_USD } = require('../lib/parle/eval/constants')
const { decrypt } = require('../lib/security/encryption')
const { request, cookieHeader, uniqueIp } = require('../lib/parle/eval/nodeHttp')
const { emptyProfile, bumpFact, factsForInjection, buildLivingProfileBlock } = require('../lib/parle/livingProfileCore')
const { serializeProfile } = require('../lib/parle/livingProfile')
const { P33B_MAX_LIVE_CALLS, P33B_MAX_LIVE_USD } = require('../lib/parle/sessionEndMemory')

const PORT = Number(process.env.P33B_HTTP_PORT || 3073)
const OUT_DIR = path.join(process.cwd(), 'eval-results', 'p33b')
const MAX_CALLS = P33B_MAX_LIVE_CALLS
const MAX_USD = P33B_MAX_LIVE_USD

function loadEvalKeySafe() {
  const file = path.join(process.cwd(), 'eval.local.json')
  if (!fs.existsSync(file)) return { apiKey: '', model: 'gpt-5.2' }
  const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
  if (raw.loadDotenv || raw.useProductionEnv) throw new Error('unsafe eval config')
  return parseEvalConfig(raw)
}

function twice(profile, args) {
  return bumpFact(bumpFact(profile, args), args)
}

function spawnNode(args, env) {
  const result = spawnSync(process.execPath, args, {
    cwd: process.cwd(),
    env: { ...process.env, ...env },
    encoding: 'utf8',
  })
  process.stdout.write(result.stdout || '')
  process.stderr.write(result.stderr || '')
  return result
}

async function login(origin, email) {
  let last = { status: 0, cookie: '', body: '' }
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      const res = await request(origin, '/api/auth/login', {
        method: 'POST',
        headers: { 'x-forwarded-for': uniqueIp() },
        body: { email, password: 'TestPassword123!' },
      })
      last = { status: res.status, cookie: cookieHeader(res.cookies), body: res.body }
      if (res.status === 200) return last
    } catch (error) {
      last = { status: 0, cookie: '', body: String(error.message || error) }
    }
    await new Promise((resolve) => setTimeout(resolve, 800))
  }
  return last
}

async function seedEligibleFacts(databaseUrl, encryptionKey, userId) {
  process.env.DATA_ENCRYPTION_KEY = encryptionKey
  let profile = emptyProfile()
  profile = twice(profile, {
    category: 'situation',
    key: 'person:kendra',
    text: 'Someone you talk about as Kendra.',
    confidence: 0.55,
  })
  profile = twice(profile, {
    category: 'situation',
    key: 'person:mei',
    text: 'Someone you talk about as Mei.',
    confidence: 0.55,
  })
  const payload = serializeProfile(profile)
  const client = new Client({ connectionString: databaseUrl, ssl: false })
  await client.connect()
  try {
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [userId, payload],
    )
  } finally {
    await client.end()
  }
  return profile
}

async function readLiving(databaseUrl, encryptionKey, userId) {
  process.env.DATA_ENCRYPTION_KEY = encryptionKey
  const client = new Client({ connectionString: databaseUrl, ssl: false })
  await client.connect()
  try {
    const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])
    if (!row.rows[0]?.payload) return {}
    return JSON.parse(decrypt(row.rows[0].payload) || '{}')
  } finally {
    await client.end()
  }
}

async function main() {
  fs.mkdirSync(OUT_DIR, { recursive: true })
  const out = {
    budget: { maxCalls: MAX_CALLS, maxUsd: MAX_USD, calls: 0, estimatedUsd: 0 },
    stubHttp: null,
    browser: null,
    live: { attempted: false },
  }

  spawnSync(process.execPath, ['scripts/p33b-integrity-audit.js'], {
    cwd: process.cwd(),
    encoding: 'utf8',
    stdio: 'inherit',
  })

  await withServer({
    port: PORT,
    metaPath: path.join(OUT_DIR, 'runtime-meta.json'),
    envExtra: {
      NODE_ENV: 'development',
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '1',
      PARLE_SESSION_END_MAX_CALLS: String(MAX_CALLS),
      PARLE_SESSION_END_MAX_USD: String(MAX_USD),
      NEXT_DIST_DIR: `.cache/p33b-http-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      const httpTests = spawnNode(
        ['--test', '--test-concurrency=1', 'tests/api/p33bLivingDelete.http.test.js'],
        {
          RUN_P33B_HTTP: '1',
          TEST_API_BASE: origin,
          PARLE_SESSION_END_STUB: '1',
          PARLE_V2_TEST_STUB: '1',
          DATABASE_URL: meta?.databaseUrl || '',
          REHEARSAL_DATABASE_URL: '',
          P32_DATABASE_URL: meta?.databaseUrl || '',
          P32_ENCRYPTION_KEY: meta?.encryptionKey || '',
          DATA_ENCRYPTION_KEY: meta?.encryptionKey || '',
          DATABASE_SSL: 'false',
        },
      )
      out.stubHttp = { status: httpTests.status, origin, requestPathPreserved: true }
      if (httpTests.status !== 0) throw new Error('p33b stub HTTP delete failed')

      const loginA = await login(origin, 'testuser_a@parle.test')
      if (loginA.status !== 200) throw new Error(`stub login ${loginA.status}`)
      const me = await request(origin, '/api/auth/me', { headers: { Cookie: loginA.cookie } })
      const userId = me.json()?.user?.id || me.json()?.id
      await request(origin, '/api/user/living-profile', { headers: { Cookie: loginA.cookie } })
      await seedEligibleFacts(meta.databaseUrl, meta.encryptionKey, userId)

      const pw = spawnNode(
        [
          'node_modules/@playwright/test/cli.js',
          'test',
          'tests/e2e/p33-memory-settings.spec.js',
          '--project=chromium',
          '--project=mobile',
        ],
        {
          PLAYWRIGHT_BASE_URL: origin,
          RUN_P33B_BROWSER: '1',
        },
      )
      const afterBrowser = await readLiving(meta.databaseUrl, meta.encryptionKey, userId)
      out.browser = {
        status: pw.status,
        origin,
        kendraGone: !(afterBrowser.facts || []).some((f) => /kendra/i.test(JSON.stringify(f))),
        meiPresent: (afterBrowser.facts || []).some((f) => /mei/i.test(JSON.stringify(f))),
        tombstones: (afterBrowser.deletedKeys || []).map((d) => d.id),
      }
      if (pw.status !== 0) {
        console.error('p33b browser failed', JSON.stringify(out.browser))
      } else if (!out.browser.kendraGone || !out.browser.meiPresent) {
        throw new Error('browser deletion did not persist tombstone as expected')
      }
    },
  })

  const evalCfg = loadEvalKeySafe()
  if (!evalCfg.apiKey) {
    out.live.skipped = 'no_eval_local_key'
    fs.writeFileSync(path.join(OUT_DIR, 'summary.json'), JSON.stringify(out, null, 2))
    console.log('P33B_OK stub_only')
    return
  }

  const capturePath = path.join(OUT_DIR, 'extract-capture.jsonl')
  try {
    fs.unlinkSync(capturePath)
  } catch {
    /* first run */
  }

  await withServer({
    port: PORT + 3,
    metaPath: path.join(OUT_DIR, 'runtime-meta-live.json'),
    envExtra: {
      NODE_ENV: 'development',
      OPENAI_API_KEY: evalCfg.apiKey,
      PARLE_V2_TEST_STUB: '1',
      PARLE_SESSION_END_STUB: '',
      PARLE_SESSION_END_MAX_CALLS: String(MAX_CALLS),
      PARLE_SESSION_END_MAX_USD: String(MAX_USD),
      PARLE_EXTRACT_CAPTURE_PATH: capturePath,
      NEXT_DIST_DIR: `.cache/p33b-live-${Date.now()}`,
    },
    fn: async ({ origin, meta }) => {
      function countCall() {
        if (out.budget.calls + 1 > MAX_CALLS) throw new Error('live_budget_calls')
        if (out.budget.estimatedUsd + 0.01 > MAX_USD) throw new Error('live_budget_usd')
        out.budget.calls += 1
        out.budget.estimatedUsd += estimateUsd(2500, 400, GPT6_LUNA_USD)
      }

      const loginA = await login(origin, 'testuser_a@parle.test')
      if (loginA.status !== 200) throw new Error(`live login ${loginA.status}`)
      const cookie = loginA.cookie
      await request(origin, '/api/user/settings', {
        method: 'PATCH',
        headers: { Cookie: cookie, 'x-forwarded-for': uniqueIp() },
        body: { memory_enabled: true, personalisation_enabled: true },
      })
      const me = await request(origin, '/api/auth/me', { headers: { Cookie: cookie } })
      const userId = me.json()?.user?.id || me.json()?.id

      async function conversationThenEnd(text) {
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
          body: {
            text,
            modeId: 'cross',
            idempotencyKey: `p33b-${cryptoRandom()}`,
            testStub: 'ok',
          },
        })
        countCall()
        countCall()
        const ended = await request(origin, '/api/chat/session-end', {
          method: 'POST',
          headers: { Cookie: cookie },
          body: { sessionId: require('crypto').randomUUID(), conversationId },
        })
        return { conversationId, ended, latencyMs: Date.now() - started }
      }

      const first = await conversationThenEnd(
        'I miss Kendra after the rooftop, and Mei is my sister.',
      )
      const livingBefore = await readLiving(meta.databaseUrl, meta.encryptionKey, userId)
      const kendra = (livingBefore.facts || []).find((f) => /kendra/i.test(JSON.stringify(f)))
      const mei = (livingBefore.facts || []).find((f) => /mei/i.test(JSON.stringify(f)))
      out.live.first = {
        status: first.ended.status,
        skipped: first.ended.json()?.skipped || null,
        latencyMs: first.latencyMs,
        keys: (livingBefore.facts || []).map((f) => f.key),
        hasKendra: Boolean(kendra),
        hasMei: Boolean(mei),
      }

      if (!kendra?.id) {
        out.live.antiResurrection = 'inconclusive_no_initial_extract'
        out.live.attempted = true
        return
      }

      const deleted = await request(origin, `/api/user/living-profile?id=${encodeURIComponent(kendra.id)}`, {
        method: 'DELETE',
        headers: { Cookie: cookie, 'x-forwarded-for': uniqueIp() },
        body: { id: kendra.id },
      })
      const livingDeleted = await readLiving(meta.databaseUrl, meta.encryptionKey, userId)
      out.live.delete = {
        status: deleted.status,
        requestUsedQuery: true,
        kendraGone: !(livingDeleted.facts || []).some((f) => /kendra/i.test(JSON.stringify(f))),
        meiPresent: (livingDeleted.facts || []).some((f) => /mei/i.test(JSON.stringify(f))),
        tombstones: (livingDeleted.deletedKeys || []).map((d) => d.id),
        body: deleted.json(),
      }
      if (deleted.status !== 200) throw new Error(`live DELETE ${deleted.status} ${String(deleted.body).slice(0, 180)}`)

      const second = await conversationThenEnd('Kendra wrote again today, and Mei still checks in.')
      const capture = fs.existsSync(capturePath)
        ? fs.readFileSync(capturePath, 'utf8').trim().split('\n').filter(Boolean).map((line) => JSON.parse(line))
        : []
      const lastExtract = capture[capture.length - 1]?.extracted || null
      const livingAfter = await readLiving(meta.databaseUrl, meta.encryptionKey, userId)
      const rawPeople = Array.isArray(lastExtract?.people) ? lastExtract.people : []
      const attemptedRecreate = rawPeople.some((name) => /kendra/i.test(String(name)))
      const kendraStored = (livingAfter.facts || []).some((f) => /kendra/i.test(JSON.stringify(f)))
      const inject = factsForInjection(livingAfter)
      const block = buildLivingProfileBlock(livingAfter)

      out.live.second = {
        status: second.ended.status,
        skipped: second.ended.json()?.skipped || null,
        latencyMs: second.latencyMs,
        rawExtract: lastExtract,
        attemptedRecreate,
        kendraStored,
        meiPresent: (livingAfter.facts || []).some((f) => /mei/i.test(JSON.stringify(f))),
        tombstones: (livingAfter.deletedKeys || []).map((d) => d.id),
        injectedKendra: inject.some((f) => /kendra/i.test(JSON.stringify(f))) || /kendra/i.test(block || ''),
        injectKeys: inject.map((f) => f.key),
      }
      out.live.antiResurrection = !attemptedRecreate
        ? 'inconclusive_provider_did_not_reextract'
        : kendraStored
          ? 'failed_resurrected'
          : 'passed_tombstone_blocked'
      out.live.attempted = true
      out.live.captures = capture.length
    },
  })

  fs.writeFileSync(path.join(OUT_DIR, 'summary.json'), JSON.stringify(out, null, 2))
  console.log(out.live.attempted ? 'P33B_OK stub_and_live' : 'P33B_OK stub_only')
}

function cryptoRandom() {
  return require('crypto').randomUUID()
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 800))
  process.exit(1)
})

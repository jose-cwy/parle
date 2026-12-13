#!/usr/bin/env node
/**
 * P1.1: synthetic local Postgres + Next HTTP checks.
 * Never uses Neon primary. Never prints secrets or reply text.
 */
const http = require('http')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

loadEnvLocal()

const PORT = Number(process.env.P1_HTTP_PORT || 3065)
const ORIGIN = `http://127.0.0.1:${PORT}`

function waitForServer(child, timeoutMs = 120_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (child.exitCode != null) {
        reject(new Error(`next exited ${child.exitCode}`))
        return
      }
      const req = http.get(`${ORIGIN}/api/health`, (res) => {
        res.resume()
        if (res.statusCode === 200 || res.statusCode === 401 || res.statusCode === 404) {
          resolve()
          return
        }
        retry()
      })
      req.on('error', retry)
      req.setTimeout(2000, () => {
        req.destroy()
        retry()
      })
    }
    const retry = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('next did not become ready'))
        return
      }
      setTimeout(tick, 500)
    }
    tick()
  })
}

function request(pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request(
      {
        hostname: '127.0.0.1',
        port: PORT,
        path: pathname,
        method,
        headers: {
          Origin: ORIGIN,
          Host: `127.0.0.1:${PORT}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
          ...headers,
        },
      },
      (res) => {
        const cookies = [].concat(res.headers['set-cookie'] || [])
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve({ status: res.statusCode, cookies, body: data })
        })
      },
    )
    req.on('error', reject)
    req.setTimeout(90_000, () => req.destroy(new Error('timeout')))
    if (body) req.write(typeof body === 'string' ? body : JSON.stringify(body))
    req.end()
  })
}

function cookieHeader(cookies) {
  return cookies
    .map((item) => String(item).split(';')[0])
    .filter(Boolean)
    .join('; ')
}

function parseSse(body) {
  return String(body || '')
    .split('\n')
    .filter((line) => line.startsWith('data: '))
    .map((line) => {
      try {
        return JSON.parse(line.slice(6))
      } catch {
        return null
      }
    })
    .filter(Boolean)
}

function startNext(env, extra) {
  const child = spawn(
    process.execPath,
    [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(PORT), '-H', '127.0.0.1'],
    {
      cwd: path.join(__dirname, '..'),
      env: { ...env, ...extra },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let log = ''
  child.stdout.on('data', (chunk) => {
    log += String(chunk)
  })
  child.stderr.on('data', (chunk) => {
    log += String(chunk)
  })
  child.log = () => log
  return child
}

async function stopNext(child) {
  if (!child || child.exitCode != null) return
  child.kill('SIGTERM')
  await new Promise((resolve) => setTimeout(resolve, 1500))
}

async function main() {
  const cluster = await startSyntheticCluster()
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    PARLE_SYNTHETIC_LOCAL: '1',
    PARLE_V2_WRITES: '1',
    NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
    DATA_ENCRYPTION_KEY: cluster.key,
    DATABASE_SSL: 'false',
    NODE_ENV: 'development',
    PORT: String(PORT),
    APP_URL: ORIGIN,
    PARLE_V2_SKIP_DAILY: '1',
  }
  delete env.REHEARSAL_DATABASE_URL

  const seed = spawnSync(process.execPath, ['scripts/seed-test-users.js'], {
    cwd: path.join(__dirname, '..'),
    env,
    encoding: 'utf8',
  })
  process.stdout.write(seed.stdout || '')
  process.stderr.write(seed.stderr || '')
  if (seed.status !== 0) {
    await cluster.stop()
    throw new Error('seed-test-users failed')
  }

  let child
  try {
    child = startNext(env, { PARLE_V2_TEST_STUB: '1' })
    await waitForServer(child)
    const httpTests = spawnSync(
      process.execPath,
      ['--test', '--test-concurrency=1', 'tests/api/p1AuthenticatedChat.http.test.js'],
      {
        cwd: path.join(__dirname, '..'),
        env: {
          ...env,
          RUN_P1_HTTP: '1',
          TEST_API_BASE: ORIGIN,
          PARLE_V2_TEST_STUB: '1',
        },
        encoding: 'utf8',
      },
    )
    process.stdout.write(httpTests.stdout || '')
    process.stderr.write(httpTests.stderr || '')
    if (httpTests.status !== 0) {
      process.stderr.write(child.log().slice(-4000))
      process.exit(httpTests.status == null ? 1 : httpTests.status)
    }

    await stopNext(child)
    child = startNext(env, { PARLE_V2_TEST_STUB: '' })
    await waitForServer(child)

    const login = await request('/api/auth/login', {
      method: 'POST',
      body: { email: 'testuser_a@parle.test', password: 'TestPassword123!' },
    })
    if (login.status !== 200) {
      throw new Error(`live login failed ${login.status}`)
    }
    const cookie = cookieHeader(login.cookies)
    const created = await request('/api/conversations', {
      method: 'POST',
      headers: { Cookie: cookie },
      body: { modeId: 'cross' },
    })
    const conversationId = JSON.parse(created.body || '{}')?.conversation?.id
    if (!conversationId) throw new Error(`live create failed ${created.status}`)
    const turns = [
      'I feel stuck after a hard week and need a grounded first response.',
      'The part that still sits with me is how quiet the evenings feel.',
      'What is one small next step that does not rush me?',
    ]
    const sendStatuses = []
    const assistantChars = []
    let lastEvents = []
    for (let i = 0; i < turns.length; i += 1) {
      const sent = await request(`/api/conversations/${conversationId}/messages`, {
        method: 'POST',
        headers: { Cookie: cookie },
        body: {
          text: turns[i],
          modeId: 'cross',
          idempotencyKey: `p1-live-${Date.now()}-${i}`,
        },
      })
      sendStatuses.push(sent.status)
      lastEvents = parseSse(sent.body)
      if (sent.status !== 200) {
        throw new Error(`live send ${i} failed ${sent.status}`)
      }
    }
    const thread = await request(`/api/conversations/${conversationId}`, {
      headers: { Cookie: cookie },
    })
    const messages = JSON.parse(thread.body || '{}').messages || []
    const roles = messages.map((row) => row.role)
    const assistants = messages.filter((row) => row.role === 'assistant')
    for (const row of assistants) assistantChars.push(String(row.text || '').length)
    const alternating = roles.length === 6 && roles.every((role, index) => role === (index % 2 === 0 ? 'user' : 'assistant'))
    console.log(JSON.stringify({
      httpTests: 'pass',
      liveLogin: login.status,
      liveCreate: created.status,
      liveSendStatuses: sendStatuses,
      liveSseDone: Boolean(lastEvents.find((row) => row.done === true)),
      liveMessageCount: messages.length,
      liveRoles: roles,
      liveAlternating: alternating,
      liveAssistantChars: assistantChars,
      liveMinAssistantChars: assistantChars.length ? Math.min(...assistantChars) : 0,
      liveProviderError: Boolean(lastEvents.some((row) => row.error)),
      origin: ORIGIN,
      synthetic: true,
    }))
  } catch (error) {
    if (child) process.stderr.write(child.log().slice(-4000))
    throw error
  } finally {
    await stopNext(child)
    await cluster.stop()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 300))
  process.exit(1)
})

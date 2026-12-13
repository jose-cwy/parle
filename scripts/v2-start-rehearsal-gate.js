/**
 * Production-like rehearsal gate: next build + next start.
 * Does not enable PARLE_V2_TEST_STUB on the server. NODE_ENV=production
 * ignores that flag even if a caller sets it.
 */
const fs = require('fs')
const http = require('http')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { CURRENT_REHEARSAL_BRANCH, PRIMARY_BRANCH_ID, EXPECTED_PROJECT_ID } = require('./rehearsalEnv')
const { signToken } = require('../lib/auth')
const { resolveV2StreamFn } = require('../lib/parle/v2TestStream')
const { apiKeyStatus, isGpt6Luna, resolveModel } = require('../lib/openai')
const { resolveWindowsDistDir } = require('../lib/parle/nextDistDir')

loadEnvLocal()

const PORT = Number(process.env.V2_HTTP_PORT || 3082)
const ORIGIN = `http://127.0.0.1:${PORT}`
const PHASE = process.env.PARLE_V2_GATE_PHASE || 'mobile-a'
const REQUIRED_BRANCH = CURRENT_REHEARSAL_BRANCH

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
        if (res.statusCode === 200) {
          resolve()
          return
        }
        retry()
      })
      req.on('error', retry)
      req.setTimeout(1500, () => {
        req.destroy()
        retry()
      })
    }
    const retry = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error('next start did not become ready'))
        return
      }
      setTimeout(tick, 400)
    }
    tick()
  })
}

function warmup(pathName) {
  return new Promise((resolve, reject) => {
    const started = Date.now()
    const req = http.get(`${ORIGIN}${pathName}`, (res) => {
      res.resume()
      if (res.statusCode && res.statusCode >= 500) {
        reject(new Error(`${pathName} ${res.statusCode}`))
        return
      }
      process.stderr.write(`WARMUP ${pathName} ${res.statusCode} ${Date.now() - started}ms\n`)
      resolve()
    })
    req.on('error', reject)
    req.setTimeout(60_000, () => {
      req.destroy()
      reject(new Error(`warmup timeout ${pathName}`))
    })
  })
}

function runPlaywright(args, env) {
  return spawnSync(
    process.execPath,
    [path.join('node_modules', '@playwright', 'test', 'cli.js'), 'test', ...args],
    { cwd: path.join(__dirname, '..'), env, encoding: 'utf8' },
  )
}

function runNodeTests(files, env) {
  return spawnSync(process.execPath, ['--test', ...files], {
    cwd: path.join(__dirname, '..'),
    env,
    encoding: 'utf8',
  })
}

function assertProductionPreflight() {
  const keyStatus = apiKeyStatus()
  const model = resolveModel([], null)
  process.stderr.write(`OPENAI_KEY_STATUS=${keyStatus}\n`)
  process.stderr.write(`OPENAI_MODEL=${model}\n`)
  if (keyStatus !== 'present') {
    throw new Error('OpenAI key is not present for production-mode rehearsal')
  }
  if (!isGpt6Luna(model) && !/^gpt-6-luna/i.test(String(model))) {
    throw new Error(`expected GPT-6 Luna, got ${model}`)
  }
  const rehearsalKey = String(process.env.REHEARSAL_DATA_ENCRYPTION_KEY || '').trim()
  const activeKey = String(process.env.DATA_ENCRYPTION_KEY || '').trim()
  if (!rehearsalKey) throw new Error('REHEARSAL_DATA_ENCRYPTION_KEY missing')
  if (activeKey !== rehearsalKey) {
    throw new Error('active DATA_ENCRYPTION_KEY is not the rehearsal key')
  }
  process.stderr.write('REHEARSAL_ENCRYPTION_KEY=active\n')
  if (String(process.env.PARLE_V2_WRITES || '') !== '1') {
    throw new Error('PARLE_V2_WRITES must be enabled only on this rehearsal process')
  }
}

function walkFiles(dir, acc = []) {
  if (!fs.existsSync(dir)) return acc
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) walkFiles(full, acc)
    else acc.push(full)
  }
  return acc
}

function scanClientBundles() {
  const distDir = resolveWindowsDistDir(['node', 'next', 'start'], process.env) || '.next'
  const staticDir = path.join(__dirname, '..', distDir, 'static')
  const files = walkFiles(staticDir).filter((file) => file.endsWith('.js') && !file.endsWith('.map'))
  let secretHits = 0
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8')
    if (/sk-(?:proj-|svcacct-)?[A-Za-z0-9]{20,}/.test(text)) secretHits += 1
    if (/REHEARSAL_DATA_ENCRYPTION_KEY|DATA_ENCRYPTION_KEY\s*[:=]/.test(text) && /[A-Za-z0-9+/]{24,}/.test(text)) {
      secretHits += 1
    }
  }
  process.stderr.write(`CLIENT_BUNDLE_SCAN files=${files.length} secret_hits=${secretHits} dist=${distDir}\n`)
  if (secretHits > 0) throw new Error('client bundle secret scan failed')
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing')
  const { setV2Rollout } = require('../lib/parle/v2Rollout')
  await setV2Rollout({ writes: true, ui: true, reason: 'rehearsal-v2-gate' })
  const cwd = path.join(__dirname, '..')

  const stubInProduction = resolveV2StreamFn(
    { headers: { 'x-parle-v2-stub': 'ok' }, body: { testStub: 'ok' } },
    { NODE_ENV: 'production', PARLE_V2_TEST_STUB: '1', PARLE_V2_WRITES: '1', NEXT_PUBLIC_PARLE_V2_SURFACE: '1' },
  )
  process.stderr.write(
    `STUB_GUARD production_stub_fn=${stubInProduction ? 'ENABLED_BUG' : 'disabled'}\n`,
  )
  if (stubInProduction) throw new Error('production stub guard failed')

  spawnSync(process.execPath, ['scripts/seed-test-users.js'], {
    cwd,
    env: process.env,
    stdio: 'inherit',
  })

  const db = require('../lib/db')
  const ident = await db.query(
    `SELECT current_setting('neon.project_id', true) AS project_id,
            current_setting('neon.branch_id', true) AS branch_id`,
  )
  const branchId = ident.rows[0]?.branch_id
  const projectId = ident.rows[0]?.project_id
  process.stderr.write(`REHEARSAL_IDENTITY=${branchId}\n`)
  process.stderr.write(`REHEARSAL_PROJECT=${projectId || 'unknown'}\n`)
  if (projectId && projectId !== EXPECTED_PROJECT_ID) {
    throw new Error(`unexpected project ${projectId}`)
  }
  if (branchId === PRIMARY_BRANCH_ID) {
    throw new Error('refusing production primary branch')
  }
  if (branchId !== REQUIRED_BRANCH) {
    throw new Error(`refusing branch ${branchId}`)
  }
  assertProductionPreflight()

  const emails = [
    'testuser_a@parle.test',
    'testuser_b@parle.test',
    'testuser_persist@parle.test',
    'testuser_guest_empty@parle.test',
    'testuser_legacy@parle.test',
  ]
  const sessionUsers = await db.query(`SELECT id, email FROM users WHERE email = ANY($1)`, [emails])
  const byEmail = Object.fromEntries(sessionUsers.rows.map((row) => [row.email, row]))
  const token = (email) => {
    const user = byEmail[email]
    return user ? signToken({ id: user.id, email: user.email }) : ''
  }

  if (process.env.PARLE_V2_SKIP_BUILD === '1') {
    process.stderr.write('NEXT_BUILD skipped\n')
    scanClientBundles()
  } else {
    process.stderr.write('NEXT_BUILD starting\n')
    const built = spawnSync(
      process.execPath,
      [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'build'],
      {
        cwd,
        env: {
          ...process.env,
          NODE_ENV: 'production',
          APP_URL: ORIGIN,
        },
        encoding: 'utf8',
      },
    )
    process.stdout.write(built.stdout || '')
    process.stderr.write(built.stderr || '')
    if (built.status !== 0) {
      throw new Error(`next build failed ${built.status}`)
    }
    process.stderr.write('NEXT_BUILD ok\n')
    scanClientBundles()
  }

  const child = spawn(
    process.execPath,
    [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'start', '-p', String(PORT), '-H', '127.0.0.1'],
    {
      cwd,
      env: {
        ...process.env,
        NODE_ENV: 'production',
        PORT: String(PORT),
        APP_URL: ORIGIN,
        PARLE_V2_TEST_STUB: '',
        PARLE_V2_SKIP_DAILY: '',
        PARLE_V2_RECOVERY: '',
        PARLE_V2_WRITES: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  let nextLog = ''
  child.stdout.on('data', (chunk) => {
    nextLog += String(chunk)
    process.stderr.write(chunk)
  })
  child.stderr.on('data', (chunk) => {
    nextLog += String(chunk)
    process.stderr.write(chunk)
  })

  const pwEnv = {
    ...process.env,
    PLAYWRIGHT_BASE_URL: ORIGIN,
    NODE_ENV: process.env.NODE_ENV,
    TEST_PARLE_SESSION_A: token('testuser_a@parle.test'),
    TEST_PARLE_SESSION_B: token('testuser_b@parle.test'),
    TEST_PARLE_SESSION_PERSIST: token('testuser_persist@parle.test'),
    TEST_PARLE_SESSION_GUEST_EMPTY: token('testuser_guest_empty@parle.test'),
    TEST_PARLE_SESSION_EMPTY: token('testuser_guest_empty@parle.test'),
    TEST_PARLE_SESSION_LEGACY: token('testuser_legacy@parle.test'),
    TEST_PARLE_SESSION_FAIL: token('testuser_persist@parle.test'),
    TEST_PARLE_SESSION_STRANGER: token('testuser_b@parle.test'),
    TEST_PARLE_LEGACY_MARKER: 'v2d3-hist-marker',
    TEST_PARLE_USER_A: byEmail['testuser_a@parle.test']?.id || '',
    TEST_PARLE_USER_B: byEmail['testuser_b@parle.test']?.id || '',
    TEST_PARLE_USER_GUEST_EMPTY: byEmail['testuser_guest_empty@parle.test']?.id || '',
  }
  delete pwEnv.PARLE_V2_TEST_STUB

  try {
    await waitForServer(child)
    await warmup('/api/health')
    await warmup('/chat')
    await warmup('/login')

    const liveIdent = await db.query(
      `SELECT current_setting('neon.branch_id', true) AS branch_id`,
    )
    process.stderr.write(`SERVER_DB_BRANCH=${liveIdent.rows[0]?.branch_id}\n`)
    process.stderr.write(`SERVER_NODE_ENV=production PORT=${PORT} PHASE=${PHASE}\n`)

    const run = (args) => {
      const result = runPlaywright(args, pwEnv)
      process.stdout.write(result.stdout || '')
      process.stderr.write(result.stderr || '')
      return result.status == null ? 1 : result.status
    }

    const fail = (status) => {
      process.stderr.write(nextLog.slice(-3000))
      process.exit(status)
    }

    const emptyUser = byEmail['testuser_guest_empty@parle.test']
    const legacyUser = byEmail['testuser_legacy@parle.test']
    const synthIds = sessionUsers.rows.map((row) => row.id).filter(Boolean)
    if (synthIds.length) {
      await db.query('DELETE FROM usage_tracking WHERE user_identifier = ANY($1)', [synthIds])
    }
    if (emptyUser?.id) {
      await db.query('DELETE FROM conversations WHERE user_id = $1', [emptyUser.id])
    }

    if (PHASE === 'cutover') {
      const { setLegacyWriteBarrier } = require('../lib/parle/legacyWriteBarrier')
      spawnSync(process.execPath, ['scripts/seed-v2d3-legacy-fixture.js'], {
        cwd,
        env: process.env,
        stdio: 'inherit',
      })
      await setLegacyWriteBarrier({ frozen: true, reason: 'rehearsal-cutover-gate' })
      const journeys = [
        [
          'tests/e2e/v2-conversations.spec.js',
          '-g',
          'Chat 1 completes then Chat 2|two tabs send|archive Chat 2|guest draft|account B',
          '--project=chromium',
        ],
        [
          'tests/e2e/v2-conversations.spec.js',
          '-g',
          'Chat 1 completes then Chat 2|archive Chat 2',
          '--project=mobile',
        ],
        [
          'tests/e2e/v2-guest-import.spec.js',
          '-g',
          'empty account persists|legacy-history account imports|failed import retains',
          '--project=chromium',
        ],
        ['tests/e2e/v2-legacy-history.spec.js', '--project=chromium'],
        ['tests/e2e/v2-cutover-freeze.spec.js', '--project=chromium'],
      ]
      let cutoverStatus = 0
      try {
        for (const args of journeys) {
          if (String(args[0] || '').includes('v2-guest-import')) {
            if (emptyUser?.id) {
              await db.query('DELETE FROM conversations WHERE user_id = $1', [emptyUser.id])
            }
            if (legacyUser?.id) {
              await db.query(
                `DELETE FROM conversations WHERE user_id = $1 AND origin = 'guest_import'`,
                [legacyUser.id],
              )
            }
          }
          const status = run(args)
          if (status !== 0) cutoverStatus = status
        }
      } finally {
        await setLegacyWriteBarrier({ frozen: false, reason: 'rehearsal-cutover-gate-reset' }).catch(() => {})
        try {
          child.kill('SIGTERM')
        } catch {
          /* ignore */
        }
      }
      if (cutoverStatus !== 0) fail(cutoverStatus)
      process.exit(0)
    }

    if (PHASE === 'mobile-a' || PHASE === 'targeted') {
      const status = run([
        'tests/e2e/v2-mobile-a-trace.spec.js',
        'tests/e2e/v2-conversations.spec.js',
        '-g',
        'first New Chat POST|Chat 1 completes then Chat 2',
        '--project=mobile',
      ])
      if (status !== 0) fail(status)
      if (PHASE === 'mobile-a') process.exit(0)
    }

    if (PHASE === 'targeted') {
      const status = run([
        'tests/e2e/v2-persist-trace.spec.js',
        'tests/e2e/v2-conversations.spec.js',
        '-g',
        'Chat 1 completes then Chat 2|Chat 2 POST UUID|refresh during drip|refresh during streaming|archive Chat 2|two tabs send',
        '--project=chromium',
        '--project=mobile',
      ])
      if (status !== 0) fail(status)
      process.exit(0)
    }

    if (PHASE === 'p16d') {
      const unit = runNodeTests(
        ['tests/unit/guestUsageLimit.test.js', 'tests/unit/p15ProductionConsistency.test.js'],
        { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
      )
      process.stdout.write(unit.stdout || '')
      process.stderr.write(unit.stderr || '')
      if (unit.status !== 0) fail(unit.status == null ? 1 : unit.status)
      const status = run(['tests/e2e/p16d-triage.spec.js', '--project=chromium'])
      if (status !== 0) fail(status)
      const ident = await db.query(
        `SELECT current_setting('neon.branch_id', true) AS branch_id`,
      )
      process.stderr.write(`P16D_SERVER_DB_BRANCH=${ident.rows[0]?.branch_id}\n`)
      process.exit(0)
    }

    if (PHASE === 'p16c5') {
      const unit = runNodeTests(
        [
          'tests/unit/p15ProductionConsistency.test.js',
          'tests/unit/chatStreamAbort.test.js',
          'tests/unit/p14cIdempotency.int.test.js',
        ],
        { ...process.env, NODE_ENV: process.env.NODE_ENV || 'test' },
      )
      process.stdout.write(unit.stdout || '')
      process.stderr.write(unit.stderr || '')
      if (unit.status !== 0) fail(unit.status == null ? 1 : unit.status)

      const runId = `p16c5-${Date.now()}`
      pwEnv.P16C5_RUN_ID = runId
      if (emptyUser?.id) {
        await db.query('DELETE FROM conversations WHERE user_id = $1', [emptyUser.id])
      }
      const p16c5Status = run(['tests/e2e/p16c5-foundation.spec.js', '--project=chromium'])
      if (p16c5Status !== 0) fail(p16c5Status)

      const leaked = await db.query(
        `SELECT COUNT(*)::int AS n FROM conversation_messages WHERE position($1 in text_enc) > 0`,
        [runId],
      )
      const recentPlain = await db.query(
        `SELECT COUNT(*)::int AS n
         FROM conversation_messages
         WHERE created_at > NOW() - INTERVAL '45 minutes'
           AND text_enc NOT LIKE 'enc:v1:%'`,
      )
      const recentEnc = await db.query(
        `SELECT COUNT(*)::int AS n
         FROM conversation_messages
         WHERE created_at > NOW() - INTERVAL '45 minutes'
           AND text_enc LIKE 'enc:v1:%'`,
      )
      process.stderr.write(
        `ENCRYPTION_AT_REST leaked_marker=${leaked.rows[0].n} recent_plain=${recentPlain.rows[0].n} recent_enc=${recentEnc.rows[0].n}\n`,
      )
      if (leaked.rows[0].n > 0 || recentPlain.rows[0].n > 0 || recentEnc.rows[0].n < 1) {
        throw new Error('encryption-at-rest check failed')
      }
      process.exit(0)
    }

    if (PHASE === 'p16c') {
      const suites = [
        ['tests/e2e/v2-conversations.spec.js', '--project=chromium'],
        ['tests/e2e/v2-conversations.spec.js', '-g', 'Chat 1 completes then Chat 2|archive Chat 2', '--project=mobile'],
        ['tests/e2e/p16-foundation-ui.spec.js', '--project=chromium'],
        ['tests/e2e/p16b-mobile-chat.spec.js', '--project=mobile'],
        ['tests/e2e/p14-stream-retry.spec.js', '--project=chromium'],
        ['tests/e2e/p13-guest-migration.spec.js', '--project=chromium'],
        ['tests/e2e/p13b-guest-import-gate.spec.js', '--project=chromium'],
        ['tests/e2e/v2-guest-import.spec.js', '-g', 'empty account persists|legacy-history account imports|failed import retains', '--project=chromium'],
      ]
      let p16cStatus = 0
      for (const args of suites) {
        if (String(args[0] || '').includes('v2-guest-import') && emptyUser?.id) {
          await db.query('DELETE FROM conversations WHERE user_id = $1', [emptyUser.id])
        }
        const status = run(args)
        if (status !== 0) p16cStatus = status
      }
      if (p16cStatus !== 0) fail(p16cStatus)
      process.exit(0)
    }

    const status = run([
      'tests/e2e/v2-conversations.spec.js',
      '--project=chromium',
      '--project=mobile',
    ])
    if (status !== 0) {
      process.stderr.write(nextLog.slice(-3000))
      process.exit(status)
    }
  } finally {
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 400))
  process.exit(1)
})

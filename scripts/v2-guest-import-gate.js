/**
 * Production-like guest-import gate on rehearsal only.
 * Creates isolated synthetic users. Does not enable production stubs.
 */
const http = require('http')
const path = require('path')
const { spawn, spawnSync } = require('child_process')
const bcrypt = require('bcryptjs')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')
const { CURRENT_REHEARSAL_BRANCH } = require('./rehearsalEnv')
const { signToken } = require('../lib/auth')
const { resolveV2StreamFn } = require('../lib/parle/v2TestStream')

loadEnvLocal()

const PORT = Number(process.env.V2_HTTP_PORT || 3083)
const ORIGIN = `http://127.0.0.1:${PORT}`
const STAMP = Date.now()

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

async function createUser(db, label) {
  const email = `guest-gate-${label}-${STAMP}@parle.test`
  const password = await bcrypt.hash('guest-gate-pass', 4)
  const inserted = await db.query(
    `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
     VALUES ($1, $2, $3, FALSE, FALSE, FALSE, now())
     RETURNING id, email`,
    [email, password, label],
  )
  return inserted.rows[0]
}

async function main() {
  if (!process.env.DATABASE_URL) throw new Error('DATABASE_URL missing')
  const { setV2Rollout } = require('../lib/parle/v2Rollout')
  const { createConversation } = require('../lib/parle/conversations')
  const { encrypt } = require('../lib/security/encryption')
  const { insertChatMessage } = require('../lib/chatMemoryDb')
  const db = require('../lib/db')

  const ident = await db.query(
    `SELECT current_setting('neon.project_id', true) AS project_id,
            current_setting('neon.branch_id', true) AS branch_id`,
  )
  const branchId = ident.rows[0]?.branch_id
  process.stderr.write(`REHEARSAL_IDENTITY=${branchId}\n`)
  if (branchId !== CURRENT_REHEARSAL_BRANCH) {
    throw new Error(`refusing branch ${branchId}`)
  }

  const stubInProduction = resolveV2StreamFn(
    { headers: { 'x-parle-v2-stub': 'ok' }, body: { testStub: 'ok' } },
    { NODE_ENV: 'production', PARLE_V2_TEST_STUB: '1' },
  )
  if (stubInProduction) throw new Error('production stub guard failed')

  await setV2Rollout({ writes: true, ui: true, reason: 'rehearsal-guest-import-gate' })

  const empty = await createUser(db, 'empty')
  const existing = await createUser(db, 'existing')
  const legacy = await createUser(db, 'legacy')
  const fail = await createUser(db, 'fail')
  const stranger = await createUser(db, 'stranger')
  const userIds = [empty.id, existing.id, legacy.id, fail.id, stranger.id]

  const priorMarker = `prior-live-${STAMP}`
  const live = await createConversation(existing.id, { origin: 'live', modeId: 'cross' })
  await db.query(
    `INSERT INTO conversation_messages
      (conversation_id, user_id, role, seq, text_enc, created_at)
     VALUES ($1, $2, 'user', 1, $3, now())`,
    [live.id, existing.id, encrypt(`keep this existing thread ${priorMarker}`)],
  )

  const legacyMarker = `legacy-src-${STAMP}`
  const legacyRow = await insertChatMessage(legacy.id, 'user', `legacy history ${legacyMarker}`)
  const legacyMemoryId = legacyRow.id

  const cwd = path.join(__dirname, '..')
  if (process.env.PARLE_V2_SKIP_BUILD === '1') {
    process.stderr.write('NEXT_BUILD skipped\n')
  } else {
    process.stderr.write('NEXT_BUILD starting\n')
    const built = spawnSync(
      process.execPath,
      [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'build'],
      {
        cwd,
        env: { ...process.env, NODE_ENV: 'production', APP_URL: ORIGIN },
        encoding: 'utf8',
      },
    )
    process.stdout.write(built.stdout || '')
    process.stderr.write(built.stderr || '')
    if (built.status !== 0) throw new Error(`next build failed ${built.status}`)
    process.stderr.write('NEXT_BUILD ok\n')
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
        PARLE_V2_WRITES: '1',
      },
      stdio: ['ignore', 'pipe', 'pipe'],
    },
  )
  child.stdout.on('data', (chunk) => process.stderr.write(chunk))
  child.stderr.on('data', (chunk) => process.stderr.write(chunk))

  const token = (user) => signToken({ id: user.id, email: user.email })
  const pwEnv = {
    ...process.env,
    PLAYWRIGHT_BASE_URL: ORIGIN,
    TEST_PARLE_SESSION_EMPTY: token(empty),
    TEST_PARLE_SESSION_EXISTING_V2: token(existing),
    TEST_PARLE_SESSION_LEGACY: token(legacy),
    TEST_PARLE_SESSION_FAIL: token(fail),
    TEST_PARLE_SESSION_STRANGER: token(stranger),
    TEST_PARLE_EXISTING_V2_CONVERSATION_ID: live.id,
    TEST_PARLE_EXISTING_V2_MARKER: priorMarker,
    TEST_PARLE_LEGACY_MARKER: legacyMarker,
  }
  delete pwEnv.PARLE_V2_TEST_STUB

  try {
    await waitForServer(child)
    const result = spawnSync(
      process.execPath,
      [
        path.join('node_modules', '@playwright', 'test', 'cli.js'),
        'test',
        'tests/e2e/v2-guest-import.spec.js',
        '--project=chromium',
      ],
      { cwd, env: pwEnv, encoding: 'utf8' },
    )
    process.stdout.write(result.stdout || '')
    process.stderr.write(result.stderr || '')
    if (result.status !== 0) {
      process.exit(result.status == null ? 1 : result.status)
    }

    const proof = await db.query(
      `
      SELECT
        (SELECT COUNT(*)::int FROM conversations WHERE user_id = $1 AND origin = 'guest_import') AS empty_guest_convos,
        (SELECT COUNT(*)::int FROM conversation_messages cm
           JOIN conversations c ON c.id = cm.conversation_id
          WHERE c.user_id = $1 AND c.origin = 'guest_import') AS empty_guest_msgs,
        (SELECT COUNT(*)::int FROM chat_memory WHERE user_id = $1) AS empty_memory,
        (SELECT COUNT(*)::int FROM conversations WHERE user_id = $2 AND origin = 'live') AS existing_live_convos,
        (SELECT COUNT(*)::int FROM conversations WHERE user_id = $2 AND origin = 'guest_import') AS existing_guest_convos,
        (SELECT COUNT(*)::int FROM conversation_messages WHERE conversation_id = $5 AND user_id = $2) AS existing_live_msgs,
        (SELECT COUNT(*)::int FROM chat_memory WHERE user_id = $2) AS existing_memory,
        (SELECT COUNT(*)::int FROM conversations WHERE user_id = $3 AND origin = 'guest_import') AS legacy_guest_convos,
        (SELECT COUNT(*)::int FROM chat_memory WHERE user_id = $3) AS legacy_memory,
        (SELECT COUNT(*)::int FROM conversation_messages cm
           JOIN conversations c ON c.id = cm.conversation_id
          WHERE c.user_id = $4) AS stranger_msgs
      `,
      [empty.id, existing.id, legacy.id, stranger.id, live.id],
    )
    const row = proof.rows[0]
    process.stderr.write(`GUEST_IMPORT_DB_PROOF=${JSON.stringify(row)}\n`)
    if (row.empty_guest_convos !== 1) throw new Error('empty account guest conversation count')
    if (row.empty_guest_msgs < 2) throw new Error('empty account guest messages missing')
    if (row.empty_memory !== 0) throw new Error('empty account wrote chat_memory')
    if (row.existing_live_convos !== 1) throw new Error('existing live conversation lost')
    if (row.existing_guest_convos !== 1) throw new Error('existing guest conversation count')
    if (row.existing_live_msgs !== 1) throw new Error('existing live messages mutated')
    if (row.existing_memory !== 0) throw new Error('existing V2 import wrote chat_memory')
    if (row.legacy_guest_convos !== 1) throw new Error('legacy account guest conversation count')
    if (row.legacy_memory !== 1) throw new Error('legacy chat_memory mutated')
    if (row.stranger_msgs !== 0) throw new Error('stranger obtained messages')

    const stillLegacy = await db.query('SELECT id FROM chat_memory WHERE id = $1 AND user_id = $2', [
      legacyMemoryId,
      legacy.id,
    ])
    if (!stillLegacy.rows[0]) throw new Error('original chat_memory row missing')
  } finally {
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
    await setV2Rollout({ writes: false, ui: false, reason: 'rehearsal-guest-import-reset' }).catch(() => {})
    await db.query('DELETE FROM users WHERE id = ANY($1::uuid[])', [userIds]).catch(() => {})
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 400))
  process.exit(1)
})

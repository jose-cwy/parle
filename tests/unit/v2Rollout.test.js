const test = require('node:test')
const assert = require('node:assert/strict')
const {
  isV2WriteFlagOn,
  isV2SurfaceEnabled,
  v2WritesAllowed,
  assertV2WritesAllowed,
  v2UiAllowed,
  readV2Rollout,
  PRIMARY_BRANCH_ID,
  REHEARSAL_BRANCH_ID,
} = require('../../lib/parle/v2Rollout')
const { EXPECTED_PROJECT_ID } = require('../../scripts/rehearsalEnv')

function mockQuery({
  branchId,
  projectId = EXPECTED_PROJECT_ID,
  writes = false,
  ui = false,
  missing = false,
  fail = false,
} = {}) {
  return async (sql) => {
    if (fail) throw new Error('db down')
    const text = String(sql)
    if (text.includes('neon.project_id')) {
      return { rows: [{ project_id: projectId, branch_id: branchId }] }
    }
    if (text.includes('to_regclass')) {
      return { rows: [{ name: missing ? null : 'parle_v2_rollout' }] }
    }
    if (text.includes('FROM parle_v2_rollout')) {
      if (missing) return { rows: [] }
      const enabled = text.includes("'writes'") || false
      return { rows: [{ enabled: writes }] }
    }
    return { rows: [] }
  }
}

function mockQueryKeyed({
  branchId,
  projectId = EXPECTED_PROJECT_ID,
  writes = false,
  ui = false,
  missing = false,
  historyReady = true,
} = {}) {
  return async (sql, params) => {
    const text = String(sql)
    if (text.includes('neon.project_id')) {
      return { rows: [{ project_id: projectId, branch_id: branchId }] }
    }
    if (text.includes('to_regclass')) {
      if (text.includes('parle_v2_rollout')) {
        return { rows: [{ name: missing ? null : 'parle_v2_rollout' }] }
      }
      if (text.includes('chat_memory')) return { rows: [{ name: 'chat_memory' }] }
      if (text.includes('user_chat_migration')) return { rows: [{ name: 'user_chat_migration' }] }
      return { rows: [{ name: missing ? null : 'parle_v2_rollout' }] }
    }
    if (text.includes('FROM parle_v2_rollout')) {
      if (missing) return { rows: [] }
      const key = params?.[0]
      return { rows: [{ enabled: key === 'writes' ? writes : ui }] }
    }
    if (text.includes('AS ready')) {
      return { rows: [{ ready: historyReady }] }
    }
    return { rows: [] }
  }
}

test('V2 writes and surface default off and are distinct from generation recovery', () => {
  assert.equal(isV2WriteFlagOn({}), false)
  assert.equal(isV2SurfaceEnabled({}), false)
  assert.equal(isV2WriteFlagOn({ PARLE_V2_WRITES: '1' }), true)
  assert.equal(isV2SurfaceEnabled({ NEXT_PUBLIC_PARLE_V2_SURFACE: '1' }), true)
  assert.equal(isV2WriteFlagOn({ PARLE_V2_OPS_CONTROL: '1', PARLE_V2_RECOVERY: '1' }), false)
})

test('client surface flag never authorizes writes', async () => {
  const allowed = await v2WritesAllowed({
    env: { NEXT_PUBLIC_PARLE_V2_SURFACE: '1' },
    query: mockQueryKeyed({ branchId: PRIMARY_BRANCH_ID, writes: true, ui: true }),
  })
  assert.equal(allowed, false)
})

test('missing rollout table fails closed even with env flag', async () => {
  const allowed = await v2WritesAllowed({
    env: { PARLE_V2_WRITES: '1' },
    query: mockQueryKeyed({ branchId: REHEARSAL_BRANCH_ID, missing: true }),
  })
  assert.equal(allowed, false)
})

test('primary stays off unless env and database writes are both on', async () => {
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({ branchId: PRIMARY_BRANCH_ID, writes: false }),
    }),
    false,
  )
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({ branchId: PRIMARY_BRANCH_ID, writes: true }),
    }),
    true,
  )
})

test('rehearsal still requires env plus database writes', async () => {
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({ branchId: REHEARSAL_BRANCH_ID, writes: false }),
    }),
    false,
  )
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({ branchId: REHEARSAL_BRANCH_ID, writes: true }),
    }),
    true,
  )
})

test('UI eligibility is server/db authoritative and ignores NEXT_PUBLIC', async () => {
  assert.equal(
    await v2UiAllowed({
      query: mockQueryKeyed({ branchId: REHEARSAL_BRANCH_ID, ui: false }),
    }),
    false,
  )
  assert.equal(
    await v2UiAllowed({
      query: mockQueryKeyed({ branchId: REHEARSAL_BRANCH_ID, ui: true }),
    }),
    true,
  )
})

test('primary UI cannot become a usable cutover when writes are off or wraps are incomplete', async () => {
  assert.equal(
    await v2UiAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({
        branchId: PRIMARY_BRANCH_ID,
        writes: false,
        ui: true,
        historyReady: true,
      }),
    }),
    false,
  )
  assert.equal(
    await v2UiAllowed({
      env: {},
      query: mockQueryKeyed({
        branchId: PRIMARY_BRANCH_ID,
        writes: true,
        ui: true,
        historyReady: true,
      }),
    }),
    false,
  )
  assert.equal(
    await v2UiAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({
        branchId: PRIMARY_BRANCH_ID,
        writes: true,
        ui: true,
        historyReady: false,
      }),
    }),
    false,
  )
  assert.equal(
    await v2UiAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({
        branchId: PRIMARY_BRANCH_ID,
        writes: true,
        ui: true,
        historyReady: true,
      }),
    }),
    true,
  )
  const partial = await readV2Rollout({
    env: { PARLE_V2_WRITES: '1' },
    query: mockQueryKeyed({
      branchId: PRIMARY_BRANCH_ID,
      writes: true,
      ui: true,
      historyReady: false,
    }),
  })
  assert.equal(partial.writes, true)
  assert.equal(partial.ui, false)
  assert.equal(partial.historyReady, false)
  assert.equal(partial.partial, true)
})

test('historyReady SQL does not treat migrated state as sufficient', () => {
  const src = require('node:fs').readFileSync(
    require('node:path').join(__dirname, '../../lib/parle/v2Rollout.js'),
    'utf8',
  )
  assert.match(src, /extra_destination|extras AS/i)
  assert.match(src, /unmapped AS/)
  assert.match(src, /m.state IS DISTINCT FROM 'migrated'/)
  assert.match(src, /COALESCE\(w.n, 0\) <> 1/)
})

test('setV2Rollout refuses primary mutation even when authorizePrimary is set', async () => {
  const { setV2Rollout } = require('../../lib/parle/v2Rollout')
  await assert.rejects(
    () => setV2Rollout({
      writes: true,
      authorizePrimary: true,
      connect: async () => ({
        async query(sql) {
          const text = String(sql)
          if (text.includes('BEGIN') || text.includes('ROLLBACK') || text.includes('COMMIT')) return { rows: [] }
          if (text.includes('neon.project_id')) {
            return { rows: [{ project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }] }
          }
          return { rows: [{ name: 'parle_v2_rollout' }] }
        },
        release() {},
      }),
    }),
    /not executable in this phase/,
  )
})

test('wrong project and unreadable identity fail closed', async () => {
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: mockQueryKeyed({
        branchId: PRIMARY_BRANCH_ID,
        projectId: 'other-project',
        writes: true,
      }),
    }),
    false,
  )
  await assert.rejects(
    () =>
      v2WritesAllowed({
        env: { PARLE_V2_WRITES: '1' },
        query: async () => {
          throw new Error('db down')
        },
      }),
    (error) => error.statusCode === 503 && error.body?.error === 'database_unavailable',
  )
  await assert.rejects(
    () =>
      assertV2WritesAllowed({
        env: { PARLE_V2_WRITES: '1' },
        query: async () => {
          throw new Error('db down')
        },
      }),
    (error) => error.statusCode === 503 && error.body?.error === 'database_unavailable',
  )
})

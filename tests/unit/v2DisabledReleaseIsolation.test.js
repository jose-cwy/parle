const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const {
  v2WritesAllowed,
  v2UiAllowed,
  isV2WriteFlagOn,
} = require('../../lib/parle/v2Rollout')
const { EXPECTED_PROJECT_ID, PRIMARY_BRANCH_ID } = require('../../scripts/rehearsalEnv')

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')
}

test('Canvas is the only /chat UI; writes stay off until rollout flags', async () => {
  const chat = read('pages/chat.js')
  assert.match(chat, /HavenChatV2/)
  assert.doesNotMatch(chat, /from '\.\.\/components\/haven\/HavenChat'/)
  assert.doesNotMatch(chat, /<HavenChat \/>/)
  assert.equal(isV2WriteFlagOn({}), false)
  assert.equal(
    await v2UiAllowed({
      env: {},
      query: async (sql) => {
        const text = String(sql)
        if (text.includes('neon.project_id')) {
          return { rows: [{ project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }] }
        }
        if (text.includes('to_regclass')) return { rows: [{ name: 'parle_v2_rollout' }] }
        if (text.includes('FROM parle_v2_rollout')) return { rows: [{ enabled: false }] }
        return { rows: [{ ready: false }] }
      },
    }),
    false,
  )
  assert.equal(
    await v2WritesAllowed({
      env: { PARLE_V2_WRITES: '1' },
      query: async (sql) => {
        const text = String(sql)
        if (text.includes('neon.project_id')) {
          return { rows: [{ project_id: EXPECTED_PROJECT_ID, branch_id: PRIMARY_BRANCH_ID }] }
        }
        if (text.includes('to_regclass')) return { rows: [{ name: 'parle_v2_rollout' }] }
        return { rows: [{ enabled: false }] }
      },
    }),
    false,
  )
})

test('deployment candidate does not start migrations, freeze, or wrap-copy', () => {
  const app = read('pages/_app.js')
  const middleware = fs.existsSync(path.join(__dirname, '../../middleware.js'))
    ? read('middleware.js')
    : ''
  assert.doesNotMatch(app, /wrapUserLegacyTimeline|setLegacyWriteBarrier|migrate\.js/)
  assert.doesNotMatch(middleware, /wrapUserLegacyTimeline|setLegacyWriteBarrier/)
  const rolloutSql = read('database/migrations/0013_parle_v2_rollout.sql')
  assert.match(rolloutSql, /DEFAULT FALSE/)
  assert.match(rolloutSql, /'writes', FALSE/)
  assert.match(rolloutSql, /'ui', FALSE/)
})

test('guest Send and legacy guest import handlers remain present', () => {
  const guest = read('pages/api/chat/guest-send.js')
  const legacyImport = read('pages/api/chat/import-guest.js')
  const haven = read('components/haven/HavenChat.js')
  assert.match(guest, /export default async function handler/)
  assert.match(legacyImport, /use_consent_import|insertChatMessage/)
  assert.match(haven, /guest-send/)
})

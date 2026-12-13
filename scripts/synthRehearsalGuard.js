const {
  PRIMARY_BRANCH_ID,
  EXPECTED_PROJECT_ID,
  CURRENT_REHEARSAL_BRANCH,
  EXPIRED_REHEARSAL_BRANCHES,
  publicHost,
} = require('./rehearsalEnv')

const REQUIRED_BRANCH = 'br-shiny-frost-apd5h6ij'
const PERSONAL_TABLES = [
  'users',
  'chat_memory',
  'conversations',
  'conversation_messages',
  'diary',
  'anonymous_sessions',
  'anonymous_messages',
  'usage_tracking',
  'guest_emails',
  'product_events',
  'parle_moments',
  'user_living_profile',
  'letters_to_self',
]

async function assertSynthRehearsalIdentity(client, { allowSyntheticUsers = false } = {}) {
  await client.query('SET default_transaction_read_only = on')
  const ident = await client.query(`
    select current_database() as db,
           current_setting('neon.project_id', true) as project_id,
           current_setting('neon.branch_id', true) as branch_id,
           current_setting('neon.endpoint_id', true) as endpoint_id
  `)
  const row = ident.rows[0] || {}
  if (row.project_id !== EXPECTED_PROJECT_ID) {
    throw new Error(`unexpected project ${row.project_id}`)
  }
  if (row.db !== 'neondb') {
    throw new Error(`unexpected database ${row.db}`)
  }
  if (row.branch_id === PRIMARY_BRANCH_ID) {
    throw new Error('refusing primary branch')
  }
  if (EXPIRED_REHEARSAL_BRANCHES.includes(row.branch_id)) {
    throw new Error(`refusing unused/expired rehearsal ${row.branch_id}`)
  }
  if (row.branch_id !== REQUIRED_BRANCH || CURRENT_REHEARSAL_BRANCH !== REQUIRED_BRANCH) {
    throw new Error(`refusing branch ${row.branch_id}`)
  }

  for (const name of PERSONAL_TABLES) {
    const exists = await client.query('select to_regclass($1) as rel', [`public.${name}`])
    if (!exists.rows[0].rel) continue
    if (name === 'users' && allowSyntheticUsers) {
      const users = await client.query(`
        select
          count(*)::int as n,
          count(*) filter (where email not like '%@parle.test')::int as foreign_n
        from users
      `)
      if (users.rows[0].foreign_n !== 0) {
        throw new Error('non-synthetic users present')
      }
      continue
    }
    const count = await client.query(`select count(*)::int as n from "${name.replace(/"/g, '""')}"`)
    if (name === 'parle_moments' && allowSyntheticUsers) continue
    if (name === 'conversations' && allowSyntheticUsers) continue
    if (name === 'conversation_messages' && allowSyntheticUsers) continue
    if (count.rows[0].n !== 0 && !allowSyntheticUsers) {
      throw new Error(`${name} is not empty (${count.rows[0].n})`)
    }
  }

  return {
    db: row.db,
    project_id: row.project_id,
    branch_id: row.branch_id,
    endpoint_id: row.endpoint_id,
  }
}

function hostOf(url) {
  return publicHost(url)
}

module.exports = {
  REQUIRED_BRANCH,
  PERSONAL_TABLES,
  assertSynthRehearsalIdentity,
  hostOf,
}

/**
 * Start an isolated local Postgres cluster with synthetic-only data and run a command.
 * Never uses Neon. Never prints connection strings or keys.
 */
const { spawn } = require('child_process')
const { startSyntheticCluster } = require('../tests/helpers/syntheticLocalDb')

async function main() {
  const args = process.argv.slice(2)
  if (!args.length) throw new Error('pass a command')
  const cluster = await startSyntheticCluster()
  const env = {
    ...process.env,
    DATABASE_URL: cluster.url,
    REHEARSAL_DATABASE_URL: '',
    PARLE_SYNTHETIC_LOCAL: '1',
    DATA_ENCRYPTION_KEY: cluster.key,
    PARLE_V2_WRITES: process.env.PARLE_V2_WRITES || '',
    DATABASE_SSL: 'false',
    NODE_ENV: process.env.NODE_ENV === 'production' ? 'test' : (process.env.NODE_ENV || 'test'),
  }
  delete env.REHEARSAL_DATABASE_URL
  try {
    const child = spawn(args[0], args.slice(1), {
      cwd: process.cwd(),
      env,
      stdio: 'inherit',
      windowsHide: true,
    })
    const code = await new Promise((resolve, reject) => {
      child.on('error', reject)
      child.on('exit', (status) => resolve(status == null ? 1 : status))
    })
    process.exit(code)
  } finally {
    await cluster.stop()
  }
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

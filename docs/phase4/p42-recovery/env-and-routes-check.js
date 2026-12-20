const fs = require('fs')
const os = require('os')
const path = require('path')
const { assertIsolatedDatabaseUrl, shouldEnforceIsolatedDatabase } = require('../../../lib/parle/assertIsolatedDatabase')

const ORIGIN = 'http://127.0.0.1:3220'
const ROUTES = [
  '/',
  '/chat',
  '/login',
  '/register',
  '/welcome',
  '/dashboard',
  '/quotes',
  '/moments',
  '/chapters',
  '/journal',
  '/terms',
  '/verify-email',
  '/api/health',
]

function hostKind(url) {
  try {
    const normalized = String(url || '').replace(/^postgres(ql)?:/i, 'http:')
    return new URL(normalized).hostname || ''
  } catch {
    return ''
  }
}

async function main() {
  const runtimePath = path.join(os.tmpdir(), 'parle-synth-runtime.json')
  const runtime = JSON.parse(fs.readFileSync(runtimePath, 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p42-recovery-env' })

  let neonRejected = null
  try {
    assertIsolatedDatabaseUrl('postgresql://user:pass@ep-example.neon.tech/db', { purpose: 'p42-recovery-neon' })
    neonRejected = 'accepted_unexpectedly'
  } catch (error) {
    neonRejected = error.code || error.message
  }

  let remoteRejected = null
  try {
    assertIsolatedDatabaseUrl('postgresql://user:pass@db.example.com/db', { purpose: 'p42-recovery-remote' })
    remoteRejected = 'accepted_unexpectedly'
  } catch (error) {
    remoteRejected = error.code || error.message
  }

  const landing = await fetch(`${ORIGIN}/`)
  const landingHtml = await landing.text()
  const meta = (landingHtml.match(/<meta[^>]+name="description"[^>]*>/gi) || []).map((row) => row.replace(/\s+/g, ' '))

  const routes = []
  for (const route of ROUTES) {
    const res = await fetch(`${ORIGIN}${route}`, { redirect: 'manual' })
    routes.push({
      route,
      status: res.status,
      location: res.headers.get('location') || null,
    })
  }

  const out = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    runtimeHostLocal: isolated.local === true,
    runtimeHost: isolated.host,
    runtimeStub: runtime.stub === true,
    shouldEnforceWithoutFlags: shouldEnforceIsolatedDatabase({}),
    shouldEnforceSynthetic: shouldEnforceIsolatedDatabase({ PARLE_SYNTHETIC_LOCAL: '1' }),
    shouldEnforceTest: shouldEnforceIsolatedDatabase({ NODE_ENV: 'test' }),
    neonRejected,
    remoteRejected,
    landingStatus: landing.status,
    landingAnonymousMeta: /anonymously/i.test(landingHtml),
    landingMetaTags: meta,
    routes,
  }
  fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
  fs.writeFileSync(path.join(__dirname, 'evidence', 'env-and-routes.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

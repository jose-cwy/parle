#!/usr/bin/env node
/**
 * Isolated LAN HTTPS origin for founder physical-device testing.
 * Synthetic database only. Stubbed chat. No paid providers. No Neon.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const http = require('http')
const https = require('https')
const net = require('net')
const { spawn, spawnSync } = require('child_process')
const { assertIsolatedDatabaseUrl } = require('../lib/parle/assertIsolatedDatabase')
const { loadEnvLocal } = require('../tests/helpers/loadEnvLocal')

loadEnvLocal()

const HTTP_PORT = Number(process.env.P45A_HTTP_PORT || 3240)
const HTTPS_PORT = Number(process.env.P45A_HTTPS_PORT || 3243)
const ROOT = path.join(__dirname, '..')
const CERT_DIR = path.join(ROOT, '.cache', 'p45a-device')
const PFX_PATH = path.join(CERT_DIR, 'p45a-device.pfx')
const CER_PATH = path.join(CERT_DIR, 'p45a-device.cer')
const META_PATH = path.join(CERT_DIR, 'runtime.json')
const PASSPHRASE = 'p45a-local-only'

function lanAddresses() {
  const out = []
  const ifaces = os.networkInterfaces()
  for (const [name, rows] of Object.entries(ifaces)) {
    for (const row of rows || []) {
      if (row.family !== 'IPv4' || row.internal) continue
      if (/vmware|virtual|vethernet|loopback/i.test(name)) continue
      out.push({ name, address: row.address })
    }
  }
  return out
}

function loadRuntime() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const isolated = assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'p45a-device' })
  if (!isolated.local) throw new Error('device runtime database is not local')
  return runtime
}

function existingCertThumbprint(hosts) {
  if (!fs.existsSync(PFX_PATH) || !fs.existsSync(CER_PATH)) return ''
  const needed = ['localhost', '127.0.0.1', ...hosts]
  const ps = `
    $ErrorActionPreference = 'Stop'
    $cert = New-Object System.Security.Cryptography.X509Certificates.X509Certificate2('${CER_PATH.replace(/\\/g, '\\\\')}')
    if ($cert.NotAfter -lt (Get-Date).AddDays(1)) { exit 2 }
    $names = @($cert.DnsNameList | ForEach-Object { $_.Unicode })
    $needed = @(${needed.map((item) => `'${item}'`).join(',')})
    foreach ($name in $needed) {
      if ($names -notcontains $name) { exit 3 }
    }
    Write-Output $cert.Thumbprint
  `
  const result = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' })
  if (result.status !== 0) return ''
  return String(result.stdout || '').trim()
}

function ensureCert(hosts) {
  fs.mkdirSync(CERT_DIR, { recursive: true })
  const reused = existingCertThumbprint(hosts)
  if (reused) return reused
  const dns = ['localhost', '127.0.0.1', ...hosts]
  const ps = `
    $ErrorActionPreference = 'Stop'
    $dns = @(${dns.map((item) => `'${item}'`).join(',')})
    $cert = New-SelfSignedCertificate -Subject 'CN=Parle P45a Isolated' -DnsName $dns -CertStoreLocation 'Cert:\\CurrentUser\\My' -KeyExportPolicy Exportable -NotAfter (Get-Date).AddDays(14) -FriendlyName 'Parle P45a Isolated'
    $pwd = ConvertTo-SecureString -String '${PASSPHRASE}' -Force -AsPlainText
    Export-PfxCertificate -Cert $cert -FilePath '${PFX_PATH.replace(/\\/g, '\\\\')}' -Password $pwd | Out-Null
    Export-Certificate -Cert $cert -FilePath '${CER_PATH.replace(/\\/g, '\\\\')}' | Out-Null
    Write-Output $cert.Thumbprint
  `
  const result = spawnSync('powershell', ['-NoProfile', '-Command', ps], { encoding: 'utf8' })
  if (result.status !== 0) {
    throw new Error(`certificate generation failed: ${(result.stderr || result.stdout || '').slice(0, 240)}`)
  }
  return String(result.stdout || '').trim()
}

function waitForPort(port, timeoutMs = 180_000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      const socket = net.connect({ host: '127.0.0.1', port }, () => {
        socket.end()
        resolve()
      })
      socket.on('error', () => {
        socket.destroy()
        if (Date.now() - started > timeoutMs) reject(new Error(`port ${port} did not open`))
        else setTimeout(tick, 400)
      })
    }
    tick()
  })
}

function proxyRequest(req, res) {
  const headers = { ...req.headers, host: req.headers.host }
  const upstream = http.request(
    {
      hostname: '127.0.0.1',
      port: HTTP_PORT,
      path: req.url,
      method: req.method,
      headers,
    },
    (up) => {
      res.writeHead(up.statusCode || 502, up.headers)
      up.pipe(res)
    },
  )
  upstream.on('error', () => {
    if (!res.headersSent) res.writeHead(502, { 'content-type': 'text/plain' })
    res.end('isolated origin unavailable')
  })
  req.on('error', () => {})
  res.on('error', () => {})
  req.pipe(upstream)
}

function proxyUpgrade(req, socket, head) {
  const upstream = net.connect(HTTP_PORT, '127.0.0.1', () => {
    upstream.write(
      `${req.method} ${req.url} HTTP/1.1\r\n` +
        Object.entries(req.headers)
          .map(([key, value]) => `${key}: ${value}`)
          .join('\r\n') +
        '\r\n\r\n',
    )
    if (head && head.length) upstream.write(head)
    socket.pipe(upstream)
    upstream.pipe(socket)
  })
  socket.on('error', () => socket.destroy())
  upstream.on('error', () => socket.destroy())
}

async function main() {
  const runtime = loadRuntime()
  const lans = lanAddresses()
  const hosts = lans.map((row) => row.address)
  const thumbprint = ensureCert(hosts)
  const origins = [
    `https://127.0.0.1:${HTTPS_PORT}`,
    `https://localhost:${HTTPS_PORT}`,
    ...hosts.map((host) => `https://${host}:${HTTPS_PORT}`),
  ]

  const persistRoot = path.join(ROOT, '.cache', 'p41-audit-cluster')
  const mediaRoot = process.env.CHAPTERS_MEDIA_ROOT || path.join(persistRoot, 'chapters-media')
  fs.mkdirSync(mediaRoot, { recursive: true })

  const env = {
    ...process.env,
    DATABASE_URL: runtime.databaseUrl,
    DATA_ENCRYPTION_KEY: runtime.encryptionKey,
    DATABASE_SSL: 'false',
    PARLE_SYNTHETIC_LOCAL: '1',
    PARLE_REQUIRE_SYNTHETIC_DB: '1',
    PARLE_V2_WRITES: '1',
    NEXT_PUBLIC_PARLE_V2_SURFACE: '1',
    PARLE_V2_TEST_STUB: '1',
    PARLE_V2_SKIP_DAILY: '1',
    PARLE_SESSION_END_STUB: '1',
    PARLE_HIDDEN_THINK: 'off',
    PARLE_SESSION_SUMMARY_GENERATE: 'off',
    PARLE_SESSION_SUMMARY_INJECT: 'off',
    PARLE_RELATIONSHIP_LEARNING: '0',
    PARLE_VOICE_TRANSCRIBE: '',
    PARLE_ALLOW_PAID_PROVIDER: '',
    OPENAI_API_KEY: 'sk-not-used-p45a-device',
    CHAPTERS_MEDIA_ROOT: mediaRoot,
    NODE_ENV: 'development',
    PORT: String(HTTP_PORT),
    APP_URL: origins[0],
    ALLOWED_ORIGINS: origins.join(','),
    NEXT_DIST_DIR: '.cache/p45a-device-next',
  }
  delete env.REHEARSAL_DATABASE_URL
  delete env.PARLE_ALLOW_REMOTE_DATABASE

  const child = spawn(
    process.execPath,
    [path.join('node_modules', 'next', 'dist', 'bin', 'next'), 'dev', '-p', String(HTTP_PORT), '-H', '127.0.0.1'],
    { cwd: ROOT, env, stdio: 'inherit' },
  )

  await waitForPort(HTTP_PORT)

  const pfx = fs.readFileSync(PFX_PATH)
  const servers = []
  const bindHosts = ['127.0.0.1', ...hosts]
  for (const host of bindHosts) {
    const server = https.createServer({ pfx, passphrase: PASSPHRASE }, proxyRequest)
    server.on('upgrade', proxyUpgrade)
    server.on('tlsClientError', () => {})
    server.on('clientError', (_error, socket) => {
      try {
        socket.destroy()
      } catch {
        /* ignore */
      }
    })
    server.on('connection', (socket) => {
      socket.on('error', () => {})
    })
    server.on('secureConnection', (socket) => {
      socket.on('error', () => {})
    })
    await new Promise((resolve, reject) => {
      server.listen(HTTPS_PORT, host, resolve)
      server.on('error', reject)
    })
    servers.push(server)
  }

  const meta = {
    startedAt: new Date().toISOString(),
    httpInternal: `http://127.0.0.1:${HTTP_PORT}`,
    httpsLocal: `https://127.0.0.1:${HTTPS_PORT}`,
    httpsLan: hosts.map((host) => `https://${host}:${HTTPS_PORT}`),
    certificate: CER_PATH,
    thumbprint,
    database: 'isolated-local-synthetic',
    stub: true,
    paidProvider: false,
  }
  fs.writeFileSync(META_PATH, JSON.stringify(meta, null, 2))
  process.stdout.write(`P45A_READY ${JSON.stringify(meta)}\n`)

  const shutdown = () => {
    for (const server of servers) server.close()
    try {
      child.kill('SIGTERM')
    } catch {
      /* ignore */
    }
    process.exit(0)
  }
  process.on('SIGINT', shutdown)
  process.on('SIGTERM', shutdown)
}

main().catch((error) => {
  console.error(String(error.message || error).slice(0, 240))
  process.exit(1)
})

const fs = require('fs')
const path = require('path')
const http = require('http')
const { spawn } = require('child_process')

function waitHealth(origin, timeoutMs = 180000) {
  const started = Date.now()
  return new Promise((resolve, reject) => {
    const tick = () => {
      if (Date.now() - started > timeoutMs) {
        reject(new Error(`health timeout for ${origin}`))
        return
      }
      const req = http.get(`${origin}/api/health`, (res) => {
        res.resume()
        if (res.statusCode === 200) resolve()
        else setTimeout(tick, 800)
      })
      req.on('error', () => setTimeout(tick, 800))
      req.setTimeout(8000, () => req.destroy())
    }
    tick()
  })
}

function startP1DevServe({ port, envExtra = {}, metaPath }) {
  const childEnv = {
    ...process.env,
    ...envExtra,
    P1_HTTP_PORT: String(port),
    PARLE_WRITE_RUNTIME_META: metaPath,
  }
  delete childEnv.REHEARSAL_DATABASE_URL
  const child = spawn(process.execPath, ['scripts/p1-dev-serve.js'], {
    cwd: process.cwd(),
    env: childEnv,
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  let out = ''
  child.stdout.on('data', (buf) => {
    out += buf.toString()
  })
  child.stderr.on('data', (buf) => {
    out += buf.toString()
  })
  return { child, logs: () => out }
}

function stopChild(child) {
  return new Promise((resolve) => {
    if (!child || child.killed) {
      resolve()
      return
    }
    const done = () => resolve()
    child.once('exit', done)
    try {
      child.kill('SIGTERM')
    } catch {
      resolve()
    }
    setTimeout(() => {
      try {
        if (process.platform === 'win32' && child.pid) {
          spawn('taskkill', ['/PID', String(child.pid), '/T', '/F'])
        } else {
          child.kill('SIGKILL')
        }
      } catch {
        /* ignore */
      }
    }, 4000)
  })
}

function readMeta(metaPath) {
  if (!fs.existsSync(metaPath)) return null
  return JSON.parse(fs.readFileSync(metaPath, 'utf8'))
}

async function withServer({ port, envExtra, metaPath, fn }) {
  try {
    if (metaPath && fs.existsSync(metaPath)) fs.unlinkSync(metaPath)
  } catch {
    /* ignore */
  }
  const { child, logs } = startP1DevServe({ port, envExtra, metaPath })
  const origin = `http://127.0.0.1:${port}`
  let exitCode = null
  child.on('exit', (code) => {
    exitCode = code
  })
  try {
    await Promise.race([
      waitHealth(origin),
      new Promise((_, reject) => {
        child.once('exit', (code) => {
          reject(new Error(`p1-dev-serve exited ${code}: ${logs().slice(-800)}`))
        })
      }),
    ])
    if (exitCode != null) throw new Error(`p1-dev-serve exited ${exitCode}: ${logs().slice(-800)}`)
    let meta = readMeta(metaPath)
    const until = Date.now() + 20000
    while (!meta && Date.now() < until) {
      await new Promise((r) => setTimeout(r, 250))
      meta = readMeta(metaPath)
    }
    return await fn({ origin, meta, child })
  } catch (error) {
    const err = new Error(`${error.message || error}\n--- serve logs ---\n${logs().slice(-1200)}`)
    throw err
  } finally {
    await stopChild(child)
  }
}

module.exports = { startP1DevServe, stopChild, waitHealth, withServer, readMeta }

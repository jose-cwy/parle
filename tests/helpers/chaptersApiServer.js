const http = require('http')
const { signToken } = require('../../lib/auth')
const { handleChaptersIndex } = require('../../lib/parle/chaptersIndexHandler')
const { handleAccountDelete } = require('../../lib/parle/accountDeleteHandler')

function decorate(req, res) {
  res.status = (code) => {
    res.statusCode = code
    return res
  }
  res.json = (body) => {
    if (!res.headersSent) res.setHeader('Content-Type', 'application/json')
    res.end(JSON.stringify(body))
    return res
  }
  res.send = (body) => {
    res.end(body)
    return res
  }
}

async function startChaptersApiServer() {
  const server = http.createServer(async (req, res) => {
    try {
      decorate(req, res)
      const url = new URL(req.url, `http://${req.headers.host || '127.0.0.1'}`)
      if (req.headers['content-type'] && String(req.headers['content-type']).includes('application/json')) {
        const chunks = []
        for await (const chunk of req) chunks.push(chunk)
        const raw = Buffer.concat(chunks).toString('utf8')
        req.body = raw ? JSON.parse(raw) : {}
      }
      if (url.pathname === '/api/chapters' || url.pathname === '/api/chapters/') {
        await handleChaptersIndex(req, res)
        return
      }
      if (url.pathname === '/api/user/account') {
        await handleAccountDelete(req, res)
        return
      }
      res.statusCode = 404
      res.end('not found')
    } catch (error) {
      if (!res.headersSent) {
        res.statusCode = 500
        res.end(JSON.stringify({ error: String(error.message || error) }))
      }
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  return {
    port,
    origin: `http://127.0.0.1:${port}`,
    close: () => new Promise((resolve) => server.close(resolve)),
  }
}

function sessionCookie(userId, email) {
  const token = signToken({ id: userId, email })
  return `hs_session=${token}`
}

function request(origin, path, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(path, origin)
    const payload = Buffer.isBuffer(body) ? body : body != null ? Buffer.from(JSON.stringify(body)) : null
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: url.pathname + url.search,
        method,
        headers: {
          origin,
          host: url.host,
          ...headers,
          ...(payload && !headers['content-length'] && !headers['Content-Length']
            ? { 'content-length': String(payload.length) }
            : {}),
        },
      },
      (res) => {
        const chunks = []
        res.on('data', (chunk) => chunks.push(chunk))
        res.on('end', () => {
          const buf = Buffer.concat(chunks)
          resolve({
            status: res.statusCode,
            headers: res.headers,
            body: buf,
            text: buf.toString('utf8'),
            json: () => {
              try {
                return JSON.parse(buf.toString('utf8'))
              } catch {
                return null
              }
            },
          })
        })
      },
    )
    req.on('error', reject)
    if (payload) req.write(payload)
    req.end()
  })
}

module.exports = {
  startChaptersApiServer,
  sessionCookie,
  request,
}

const http = require('http')

function request(origin, pathname, { method = 'GET', headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const url = new URL(pathname, origin)
    const payload = body == null ? null : JSON.stringify(body)
    const req = http.request(
      {
        hostname: url.hostname,
        port: url.port,
        path: `${url.pathname}${url.search}`,
        method,
        headers: {
          'Content-Type': 'application/json',
          Origin: origin,
          ...(payload ? { 'Content-Length': Buffer.byteLength(payload) } : {}),
          ...headers,
        },
      },
      (res) => {
        const cookies = [].concat(res.headers['set-cookie'] || [])
        let data = ''
        res.on('data', (chunk) => {
          data += chunk
        })
        res.on('end', () => {
          resolve({
            status: res.statusCode,
            cookies,
            body: data,
            requestPath: `${url.pathname}${url.search}`,
            json: () => {
              try {
                return JSON.parse(data)
              } catch {
                return null
              }
            },
          })
        })
      },
    )
    req.on('error', reject)
    req.setTimeout(120_000, () => req.destroy(new Error('timeout')))
    if (payload) req.write(payload)
    req.end()
  })
}

function cookieHeader(cookies) {
  return (cookies || [])
    .map((item) => String(item).split(';')[0])
    .filter(Boolean)
    .join('; ')
}

function uniqueIp(prefix = '203.0.113') {
  return `${prefix}.${1 + Math.floor(Math.random() * 250)}`
}

module.exports = { request, cookieHeader, uniqueIp }

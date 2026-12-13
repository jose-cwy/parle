const test = require('node:test')
const assert = require('node:assert/strict')
const http = require('http')
const { request } = require('../../lib/parle/eval/nodeHttp')

test('P3.3b HTTP client preserves query string and JSON DELETE body', async () => {
  const seen = []
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    let raw = ''
    req.on('data', (chunk) => {
      raw += chunk
    })
    req.on('end', () => {
      seen.push({
        method: req.method,
        path: req.url,
        searchId: url.searchParams.get('id'),
        raw,
      })
      res.writeHead(200, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify({ ok: true, id: url.searchParams.get('id') }))
    })
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  const origin = `http://127.0.0.1:${port}`
  try {
    const factId = '11111111-1111-4111-8111-111111111111'
    const res = await request(origin, `/api/user/living-profile?id=${encodeURIComponent(factId)}`, {
      method: 'DELETE',
      body: { id: factId },
    })
    assert.equal(res.status, 200)
    assert.match(res.requestPath, /id=11111111-1111-4111-8111-111111111111/)
    assert.equal(seen[0].searchId, factId)
    assert.match(seen[0].raw, /11111111-1111-4111-8111-111111111111/)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

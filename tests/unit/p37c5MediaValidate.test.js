const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const http = require('http')
const path = require('path')
const { inspectChapterMedia } = require('../../lib/parle/chaptersMediaValidate')
const { readRawBody } = require('../../lib/parle/chaptersUpload')

const FIXTURES = path.join(__dirname, '../fixtures/p38b')

function webmMagic(extra = Buffer.alloc(32, 1)) {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), extra])
}

function webmWithDurationMs(ms) {
  const duration = Buffer.alloc(8)
  duration.writeDoubleBE(ms, 0)
  // EBML + Segment(0x18538067) skip by walking; Duration id 0x4489 size 8
  return Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3, 0x80]),
    Buffer.from([0x44, 0x89, 0x88]),
    duration,
  ])
}

test('inspects webm magic, duration metadata, and rejects spoofed declarations', () => {
  const valid = fs.readFileSync(path.join(FIXTURES, 'valid-8s.webm'))
  const ok = inspectChapterMedia(valid, { mime: 'video/webm', clientDurationMs: 1500 })
  assert.equal(ok.ok, true)
  assert.equal(ok.parsedDuration, true)
  assert.equal(ok.independent, true)
  assert.ok(ok.durationMs > 7000 && ok.durationMs < 9500)
  const spoofedClient = inspectChapterMedia(valid, { mime: 'video/webm', clientDurationMs: 1 })
  assert.equal(spoofedClient.ok, true)
  assert.equal(spoofedClient.durationMs, ok.durationMs)

  const unreadable = inspectChapterMedia(webmMagic(), { mime: 'video/webm', clientDurationMs: 1500 })
  assert.equal(unreadable.ok, false)
  assert.match(unreadable.error || '', /could not be read/)

  const metadataOnly = inspectChapterMedia(webmWithDurationMs(3200), {
    mime: 'video/webm',
    clientDurationMs: 400,
  })
  assert.equal(metadataOnly.ok, false)

  const tooLong = inspectChapterMedia(fs.readFileSync(path.join(FIXTURES, 'over-length.webm')), {
    mime: 'video/webm',
    clientDurationMs: 1000,
  })
  assert.equal(tooLong.ok, false)
  assert.match(tooLong.error || '', /five-minute/)

  const truncated = inspectChapterMedia(fs.readFileSync(path.join(FIXTURES, 'truncated.webm')), {
    mime: 'video/webm',
    clientDurationMs: 8000,
  })
  assert.equal(truncated.ok, false)

  const zip = inspectChapterMedia(Buffer.from('PK\x03\x04nope'), {
    mime: 'video/webm',
    clientDurationMs: 1000,
  })
  assert.equal(zip.ok, false)

  const mismatch = inspectChapterMedia(webmMagic(), {
    mime: 'audio/mpeg',
    clientDurationMs: 1000,
  })
  assert.equal(mismatch.ok, false)
})

test('readRawBody rejects an actual oversized HTTP request and stops reading', async () => {
  const maxBytes = 8192
  const transmitted = 12_000
  const server = http.createServer(async (req, res) => {
    try {
      const buf = await readRawBody(req, maxBytes)
      res.writeHead(200, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ bytes: buf.length }))
    } catch (error) {
      res.writeHead(error.statusCode || 500, { 'content-type': 'application/json' })
      res.end(JSON.stringify({ error: error.message, statusCode: error.statusCode || 500 }))
    }
  })
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
  const { port } = server.address()
  try {
    const rejected = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/',
        method: 'POST',
        headers: { 'content-type': 'application/octet-stream', 'content-length': String(transmitted) },
      }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }))
      })
      req.on('error', reject)
      req.write(Buffer.alloc(transmitted, 7))
      req.end()
    })
    assert.equal(rejected.status, 413)
    assert.match(rejected.body, /too_large/)

    const accepted = await new Promise((resolve, reject) => {
      const req = http.request({
        hostname: '127.0.0.1',
        port,
        path: '/',
        method: 'POST',
        headers: { 'content-length': '100' },
      }, (res) => {
        const chunks = []
        res.on('data', (c) => chunks.push(c))
        res.on('end', () => resolve({ status: res.statusCode, body: Buffer.concat(chunks).toString() }))
      })
      req.on('error', reject)
      req.write(Buffer.alloc(100, 3))
      req.end()
    })
    assert.equal(accepted.status, 200)
    assert.equal(JSON.parse(accepted.body).bytes, 100)
  } finally {
    await new Promise((resolve) => server.close(resolve))
  }
})

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')

test('CSP allows Chapters review playback from blob URLs', () => {
  const source = fs.readFileSync(path.join(__dirname, '../../middleware.js'), 'utf8')
  assert.match(source, /media-src 'self' blob:/)
})

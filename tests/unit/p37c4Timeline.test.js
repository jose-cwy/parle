import test from 'node:test'
import assert from 'node:assert/strict'
import { createRequire } from 'module'
import { groupChaptersByMonth } from '../../lib/parle/chaptersFixtures.js'

const require = createRequire(import.meta.url)
const { normalizeThumbMime, thumbLooksValid } = require('../../lib/parle/chaptersLimits.js')

test('chapters group by local month and keep newest-first order', () => {
  const items = [
    { id: 'a', recordedAt: '2026-12-13T10:00:00.000Z' },
    { id: 'b', recordedAt: '2026-12-01T10:00:00.000Z' },
    { id: 'c', recordedAt: '2026-10-02T10:00:00.000Z' },
  ]
  const grouped = groupChaptersByMonth(items)
  assert.equal(grouped.length >= 2, true)
  assert.equal(grouped[0].items[0].id, 'a')
  assert.equal(grouped[grouped.length - 1].items[0].id, 'c')
  assert.match(grouped[0].label, /2026/)
})

test('thumbnail mime allowlist rejects non-images', () => {
  assert.equal(normalizeThumbMime('image/jpeg'), 'image/jpeg')
  assert.equal(normalizeThumbMime('image/jpg'), 'image/jpeg')
  assert.equal(normalizeThumbMime('video/webm'), '')
  const jpeg = Buffer.from([0xff, 0xd8, 0xff, 0xdb, ...Array(12).fill(1)])
  assert.equal(thumbLooksValid(jpeg, 'image/jpeg'), true)
  assert.equal(thumbLooksValid(Buffer.from('not-an-image-bytes-here'), 'image/jpeg'), false)
})

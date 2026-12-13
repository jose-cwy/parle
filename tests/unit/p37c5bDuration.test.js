const test = require('node:test')
const assert = require('node:assert/strict')
const { inspectChapterMedia, independentDurationMs } = require('../../lib/parle/chaptersMediaValidate')
const { buildWebm, truncatedWebm, magicOnlyWebm } = require('../../lib/parle/chaptersTestWebm')

test('independent WebM duration ignores client headers and missing Duration elements', () => {
  const withMeta = buildWebm({ durationMs: 2400, includeDuration: true })
  const withoutMeta = buildWebm({ durationMs: 2400, includeDuration: false })
  const okMeta = inspectChapterMedia(withMeta, { mime: 'video/webm' })
  const okBare = inspectChapterMedia(withoutMeta, { mime: 'video/webm' })
  assert.equal(okMeta.ok, true)
  assert.equal(okBare.ok, true)
  assert.equal(okMeta.independent, true)
  assert.ok(okBare.durationMs >= 2000)
  assert.ok(Math.abs(okBare.durationMs - 2400) < 50)

  const overBare = inspectChapterMedia(buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: false }), {
    mime: 'video/webm',
  })
  assert.equal(overBare.ok, false)
  assert.match(overBare.error, /five-minute/)

  const spoofedDuration = buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: true })
  const overMeta = inspectChapterMedia(spoofedDuration, { mime: 'video/webm' })
  assert.equal(overMeta.ok, false)

  const truncated = inspectChapterMedia(truncatedWebm(), { mime: 'video/webm' })
  assert.equal(truncated.ok, false)
  const magic = inspectChapterMedia(magicOnlyWebm(), { mime: 'video/webm' })
  assert.equal(magic.ok, false)

  const audio = inspectChapterMedia(buildWebm({ durationMs: 1800, tracks: 'audio' }), { mime: 'audio/webm' })
  assert.equal(audio.ok, true)

  const near = inspectChapterMedia(buildWebm({ durationMs: 5 * 60 * 1000 }), { mime: 'video/webm' })
  assert.equal(near.ok, true)
  const overSlack = inspectChapterMedia(buildWebm({ durationMs: 5 * 60 * 1000 + 4000 }), { mime: 'video/webm' })
  assert.equal(overSlack.ok, false)

  assert.equal(independentDurationMs(magicOnlyWebm(), 'webm'), null)
})

test('other claimed formats reject when duration cannot be established from the bitstream', () => {
  const fakeMp4 = Buffer.concat([
    Buffer.alloc(4),
    Buffer.from('ftypisom'),
    Buffer.alloc(24, 0),
  ])
  const mp4 = inspectChapterMedia(fakeMp4, { mime: 'video/mp4' })
  assert.equal(mp4.ok, false)

  const ogg = inspectChapterMedia(Buffer.concat([Buffer.from('OggS'), Buffer.alloc(40, 0)]), { mime: 'audio/ogg' })
  assert.equal(ogg.ok, false)

  const mpeg = inspectChapterMedia(Buffer.from([0xff, 0xfb, 0x90, 0x00, 0, 0, 0, 0]), { mime: 'audio/mpeg' })
  assert.equal(mpeg.ok, false)
})

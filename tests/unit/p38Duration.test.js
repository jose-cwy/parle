const test = require('node:test')
const assert = require('node:assert/strict')
const { inspectChapterMedia } = require('../../lib/parle/chaptersMediaValidate')
const { buildWebm, truncatedWebm } = require('../../lib/parle/chaptersTestWebm')

test('duration inspection reads clusters beyond the former 4 MiB window', () => {
  const pad = 4 * 1024 * 1024 + 64 * 1024
  const valid = buildWebm({ durationMs: 1800, prefixPadBytes: pad, tracks: 'video' })
  assert.ok(valid.length > 4 * 1024 * 1024)
  const ok = inspectChapterMedia(valid, { mime: 'video/webm' })
  assert.equal(ok.ok, true, ok.error)
  assert.ok(ok.durationMs >= 1700)

  const over = inspectChapterMedia(
    buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: false, prefixPadBytes: pad, tracks: 'video' }),
    { mime: 'video/webm' },
  )
  assert.equal(over.ok, false)
  assert.match(over.error, /five-minute/)

  const misleading = inspectChapterMedia(
    buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: true, prefixPadBytes: pad, tracks: 'video' }),
    { mime: 'video/webm' },
  )
  assert.equal(misleading.ok, false)

  const audio = inspectChapterMedia(buildWebm({ durationMs: 1600, tracks: 'audio' }), { mime: 'audio/webm' })
  assert.equal(audio.ok, true)

  const videoAsAudio = inspectChapterMedia(buildWebm({ durationMs: 1600, tracks: 'video' }), { mime: 'audio/webm' })
  assert.equal(videoAsAudio.ok, false)

  const audioAsVideo = inspectChapterMedia(buildWebm({ durationMs: 1600, tracks: 'audio' }), { mime: 'video/webm' })
  assert.equal(audioAsVideo.ok, false)

  assert.equal(inspectChapterMedia(truncatedWebm(), { mime: 'video/webm' }).ok, false)
})

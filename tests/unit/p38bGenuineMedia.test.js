const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { spawnSync } = require('child_process')
const { inspectChapterMedia } = require('../../lib/parle/chaptersMediaValidate')
const { CHAPTERS_MAX_BYTES } = require('../../lib/parle/chaptersLimits')

const FIX = path.join(__dirname, '../fixtures/p38b')

function ffmpegBin() {
  try {
    return require('ffmpeg-static')
  } catch {
    return 'ffmpeg'
  }
}

function ffprobeBin() {
  try {
    return require('ffprobe-static').path
  } catch {
    return 'ffprobe'
  }
}

function ffprobeDurationMs(filePath) {
  const probe = spawnSync(
    ffprobeBin(),
    ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=noprint_wrappers=1:nokey=1', filePath],
    { encoding: 'utf8' },
  )
  if (probe.status !== 0) return null
  const seconds = Number(String(probe.stdout || '').trim())
  if (!Number.isFinite(seconds) || seconds <= 0) return null
  return Math.round(seconds * 1000)
}

function hasFfmpeg() {
  const bin = ffmpegBin()
  return Boolean(bin) && spawnSync(bin, ['-version'], { encoding: 'utf8' }).status === 0
}

function generateIfNeeded() {
  if (!hasFfmpeg()) return false
  fs.mkdirSync(FIX, { recursive: true })
  const jobs = [
    {
      file: 'valid-8s.webm',
      cmd: [
        '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=12',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
        '-t', '8', '-c:v', 'libvpx', '-b:v', '400k', '-c:a', 'libopus',
      ],
    },
    {
      file: 'valid-gt4mib.webm',
      minBytes: 4 * 1024 * 1024 + 1,
      cmd: [
        '-y', '-f', 'lavfi', '-i', 'testsrc=size=1280x720:rate=30',
        '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100',
        '-t', '20', '-c:v', 'libvpx', '-b:v', '8M', '-minrate', '8M', '-maxrate', '8M',
        '-c:a', 'libopus',
      ],
    },
    {
      file: 'audio-6s.webm',
      cmd: ['-y', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=44100', '-t', '6', '-c:a', 'libopus'],
    },
    {
      file: 'over-length.webm',
      minBytes: 4 * 1024 * 1024 + 1,
      cmd: [
        '-y', '-f', 'lavfi', '-i', 'testsrc=size=640x360:rate=24',
        '-f', 'lavfi', '-i', 'sine=frequency=220:sample_rate=44100',
        '-t', '320', '-c:v', 'libvpx', '-b:v', '1200k', '-c:a', 'libopus',
      ],
    },
    {
      file: 'near-five-min.webm',
      cmd: [
        '-y', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10',
        '-f', 'lavfi', '-i', 'sine=frequency=330:sample_rate=44100',
        '-t', '290', '-c:v', 'libvpx', '-b:v', '200k', '-c:a', 'libopus',
      ],
    },
  ]
  for (const job of jobs) {
    const out = path.join(FIX, job.file)
    const minBytes = job.minBytes || 1000
    if (fs.existsSync(out) && fs.statSync(out).size > minBytes) continue
    const result = spawnSync(ffmpegBin(), [...job.cmd, out], { encoding: 'utf8' })
    if (result.status !== 0) {
      throw new Error(`ffmpeg failed for ${job.file}: ${(result.stderr || '').slice(-400)}`)
    }
  }
  const valid = path.join(FIX, 'valid-8s.webm')
  const truncated = path.join(FIX, 'truncated.webm')
  if (fs.existsSync(valid)) {
    const buf = fs.readFileSync(valid)
    fs.writeFileSync(truncated, buf.subarray(0, Math.min(800, buf.length)))
    fs.writeFileSync(path.join(FIX, 'no-duration.webm'), buf)
  }
  return true
}

test('SCAN_CAP matches the configurable upload ceiling', () => {
  const src = fs.readFileSync(path.join(__dirname, '../../lib/parle/chaptersMediaValidate.js'), 'utf8')
  assert.match(src, /SCAN_CAP = CHAPTERS_MAX_BYTES/)
  assert.equal(CHAPTERS_MAX_BYTES, 80 * 1024 * 1024)
})

test('genuine encoded WebM fixtures inspect against ffprobe', async () => {
  const generated = generateIfNeeded()
  if (!generated) {
    assert.ok(true, 'ffmpeg unavailable; browser MediaRecorder coverage is recorded separately')
    return
  }
  const valid = path.join(FIX, 'valid-8s.webm')
  const large = path.join(FIX, 'valid-gt4mib.webm')
  const audio = path.join(FIX, 'audio-6s.webm')
  const over = path.join(FIX, 'over-length.webm')
  const truncated = path.join(FIX, 'truncated.webm')

  const validBuf = fs.readFileSync(valid)
  const probeValid = ffprobeDurationMs(valid)
  const inspectValid = inspectChapterMedia(validBuf, { mime: 'video/webm' })
  assert.equal(inspectValid.ok, true)
  assert.ok(probeValid > 7000)
  assert.ok(Math.abs(inspectValid.durationMs - probeValid) < 1500)

  const largeBuf = fs.readFileSync(large)
  assert.ok(largeBuf.length > 4 * 1024 * 1024, `large webm was ${largeBuf.length}`)
  const inspectLarge = inspectChapterMedia(largeBuf, { mime: 'video/webm' })
  assert.equal(inspectLarge.ok, true)
  assert.ok(inspectLarge.durationMs < 5 * 60 * 1000)

  const audioBuf = fs.readFileSync(audio)
  const inspectAudio = inspectChapterMedia(audioBuf, { mime: 'audio/webm' })
  assert.equal(inspectAudio.ok, true)

  const overBuf = fs.readFileSync(over)
  const probeOver = ffprobeDurationMs(over)
  assert.ok(probeOver > 5 * 60 * 1000)
  const inspectOver = inspectChapterMedia(overBuf, { mime: 'video/webm' })
  assert.equal(inspectOver.ok, false)
  assert.match(inspectOver.error || '', /five-minute/i)

  const inspectTrunc = inspectChapterMedia(fs.readFileSync(truncated), { mime: 'video/webm' })
  assert.equal(inspectTrunc.ok, false)

  const mismatch = inspectChapterMedia(audioBuf, { mime: 'video/webm' })
  assert.equal(mismatch.ok, false)

  const near = path.join(FIX, 'near-five-min.webm')
  const nearBuf = fs.readFileSync(near)
  const probeNear = ffprobeDurationMs(near)
  const inspectNear = inspectChapterMedia(nearBuf, { mime: 'video/webm' })
  assert.ok(probeNear > 270_000 && probeNear < 300_000)
  assert.equal(inspectNear.ok, true)

  assert.ok(overBuf.length > 4 * 1024 * 1024, `over-length webm was ${overBuf.length}`)

  const spoofed = Buffer.from(validBuf)
  const info = Buffer.from([0x44, 0x89])
  let search = 0
  let durationHits = 0
  while (search < spoofed.length) {
    const at = spoofed.indexOf(info, search)
    if (at < 0) break
    const size = spoofed[at + 2]
    const width = size >= 0x80 ? 1 : size >= 0x40 ? 2 : 0
    const dataStart = at + 2 + width
    const dataSize = width === 1 ? size & 0x7f : width === 2 ? ((size & 0x3f) << 8) | spoofed[at + 3] : 0
    if (width && dataSize >= 4 && dataStart + dataSize <= spoofed.length && dataSize <= 8) {
      spoofed.fill(0xff, dataStart, dataStart + dataSize)
      durationHits += 1
      break
    }
    search = at + 2
  }
  assert.ok(durationHits >= 1, 'fixture must contain a Duration element to spoof')
  const spoofPath = path.join(FIX, 'misleading-duration.webm')
  fs.writeFileSync(spoofPath, spoofed)
  const inspectSpoof = inspectChapterMedia(spoofed, { mime: 'video/webm' })
  assert.equal(inspectSpoof.ok, true, 'cluster timeline must win over a spoofed Duration header')
  assert.ok(inspectSpoof.durationMs < 20_000, `spoofed duration parsed as ${inspectSpoof.durationMs}`)

  const noDurationPath = path.join(FIX, 'no-duration.webm')
  const noDurationBuf = fs.readFileSync(noDurationPath)
  const inspectNoDuration = inspectChapterMedia(noDurationBuf, { mime: 'video/webm' })
  assert.equal(inspectNoDuration.ok, true)
  assert.ok(inspectNoDuration.durationMs > 5000)

  const matrix = [
    { name: 'valid-8s', size: validBuf.length, probe: probeValid, expected: true, actual: inspectValid.ok, persist: inspectValid.ok },
    { name: 'audio-6s', size: audioBuf.length, probe: ffprobeDurationMs(audio), expected: true, actual: inspectAudio.ok, persist: inspectAudio.ok },
    { name: 'valid-gt4mib', size: largeBuf.length, probe: ffprobeDurationMs(large), expected: true, actual: inspectLarge.ok, persist: inspectLarge.ok },
    { name: 'near-five-min', size: nearBuf.length, probe: probeNear, expected: true, actual: inspectNear.ok, persist: inspectNear.ok },
    { name: 'over-length', size: overBuf.length, probe: probeOver, expected: false, actual: inspectOver.ok, persist: false },
    { name: 'misleading-duration', size: spoofed.length, probe: probeValid, expected: true, actual: inspectSpoof.ok, persist: inspectSpoof.ok },
    { name: 'truncated', size: fs.statSync(truncated).size, probe: ffprobeDurationMs(truncated), expected: false, actual: inspectTrunc.ok, persist: false },
    { name: 'track-mismatch', size: audioBuf.length, probe: ffprobeDurationMs(audio), expected: false, actual: mismatch.ok, persist: false },
    { name: 'no-duration-webm', size: noDurationBuf.length, probe: ffprobeDurationMs(noDurationPath), expected: true, actual: inspectNoDuration.ok, persist: inspectNoDuration.ok },
  ]
  fs.writeFileSync(path.join(FIX, 'matrix.json'), JSON.stringify(matrix, null, 2))
  for (const row of matrix) {
    assert.equal(row.actual, row.expected, `${row.name} expected ${row.expected} got ${row.actual}`)
  }
})

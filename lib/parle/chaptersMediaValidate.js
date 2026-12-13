const { CHAPTERS_MAX_SECONDS, CHAPTERS_DURATION_SLACK_MS, CHAPTERS_MAX_BYTES } = require('./chaptersLimits')

const WEBM_MAGIC = Buffer.from([0x1a, 0x45, 0xdf, 0xa3])
const MAX_DURATION_MS = CHAPTERS_MAX_SECONDS * 1000 + CHAPTERS_DURATION_SLACK_MS
const SCAN_CAP = CHAPTERS_MAX_BYTES

function sniffContainer(buffer) {
  if (!buffer || buffer.length < 8) return ''
  if (buffer.subarray(0, 4).equals(WEBM_MAGIC)) return 'webm'
  if (buffer.subarray(4, 8).toString('ascii') === 'ftyp') return 'mp4'
  if (buffer.subarray(0, 4).toString('ascii') === 'OggS') return 'ogg'
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') return 'mpeg'
  if (buffer[0] === 0xff && (buffer[1] & 0xe0) === 0xe0) return 'mpeg'
  return ''
}

function containerMatchesMime(container, mime) {
  if (!container) return false
  if (mime.includes('webm')) return container === 'webm'
  if (mime.includes('mp4')) return container === 'mp4'
  if (mime.includes('ogg')) return container === 'ogg'
  if (mime.includes('mpeg')) return container === 'mpeg'
  return false
}

function readVint(buffer, offset, { keepMarker = false } = {}) {
  if (offset >= buffer.length) return null
  const first = buffer[offset]
  let width = 1
  let mask = 0x80
  while (width <= 8 && (first & mask) === 0) {
    width += 1
    mask >>= 1
  }
  if (width > 8 || offset + width > buffer.length) return null
  let value = keepMarker ? first : first & (mask - 1)
  for (let i = 1; i < width; i += 1) value = (value << 8) | buffer[offset + i]
  return { value, width }
}

function readUnsigned(buffer, start, size) {
  if (size <= 0 || start + size > buffer.length) return 0
  let value = 0
  for (let i = 0; i < size; i += 1) value = value * 256 + buffer[start + i]
  return value
}

function parseWebmBitstreamDurationMs(buffer) {
  return parseWebmBitstream(buffer).durationMs
}

function parseWebmBitstream(buffer) {
  const end = Math.min(buffer.length, SCAN_CAP)
  let scaleNs = 1_000_000
  let maxTicks = 0
  let clusterTicks = 0
  let sawCluster = false
  let sawBlock = false
  let videoTracks = 0
  let audioTracks = 0
  let i = 0
  while (i < end - 2) {
    const id = readVint(buffer, i, { keepMarker: true })
    if (!id) break
    const size = readVint(buffer, i + id.width)
    if (!size) break
    const dataStart = i + id.width + size.width
    const unknown = size.value === (2 ** (7 * size.width)) - 1
    const dataEnd = unknown ? end : Math.min(end, dataStart + size.value)
    if (id.value === 0x2ad7b1 && size.value > 0 && dataStart + size.value <= buffer.length) {
      const scale = readUnsigned(buffer, dataStart, size.value)
      if (scale > 0) scaleNs = scale
    }
    if (id.value === 0xe7 && size.value > 0 && dataStart + size.value <= buffer.length) {
      clusterTicks = readUnsigned(buffer, dataStart, size.value)
      sawCluster = true
      maxTicks = Math.max(maxTicks, clusterTicks)
    }
    if (id.value === 0x83 && size.value === 1 && dataStart < buffer.length) {
      const type = buffer[dataStart]
      if (type === 1) videoTracks += 1
      if (type === 2) audioTracks += 1
    }
    if ((id.value === 0xa3 || id.value === 0xa1) && dataStart + 3 <= buffer.length) {
      const track = readVint(buffer, dataStart)
      if (track && dataStart + track.width + 2 <= buffer.length) {
        const rel = buffer.readInt16BE(dataStart + track.width)
        sawBlock = true
        maxTicks = Math.max(maxTicks, clusterTicks + Math.max(0, rel))
      }
    }
    const descend = (
      id.value === 0x1a45dfa3
      || id.value === 0x18538067
      || id.value === 0x1549a966
      || id.value === 0x1654ae6b
      || id.value === 0xae
      || id.value === 0x1f43b675
      || id.value === 0xa0
    )
    if (descend) {
      i = dataStart
      continue
    }
    i = dataEnd
    if (i <= dataStart) i = dataStart + 1
  }
  if (!sawCluster && !sawBlock) {
    return { durationMs: null, videoTracks, audioTracks }
  }
  const durationMs = (maxTicks * scaleNs) / 1e6
  if (!Number.isFinite(durationMs) || durationMs < 1) {
    return { durationMs: null, videoTracks, audioTracks }
  }
  return { durationMs: Math.round(durationMs), videoTracks, audioTracks }
}

function parseMp4BitstreamDurationMs(buffer) {
  const end = Math.min(buffer.length, SCAN_CAP)
  let offset = 0
  let fromMdhd = 0
  let fromStts = 0
  let timescale = 0
  function walk(start, limit) {
    let pos = start
    while (pos + 8 <= limit) {
      let size = buffer.readUInt32BE(pos)
      const type = buffer.subarray(pos + 4, pos + 8).toString('ascii')
      let header = 8
      if (size === 1 && pos + 16 <= limit) {
        size = Number(buffer.readBigUInt64BE(pos + 8))
        header = 16
      }
      if (!size || size < 8) break
      const boxEnd = Math.min(limit, pos + size)
      if (type === 'moov' || type === 'trak' || type === 'mdia' || type === 'minf' || type === 'stbl') {
        walk(pos + header, boxEnd)
      } else if (type === 'mdhd' && pos + header + 24 <= buffer.length) {
        const version = buffer[pos + header]
        const ts = version === 1
          ? buffer.readUInt32BE(pos + header + 20)
          : buffer.readUInt32BE(pos + header + 12)
        const dur = version === 1
          ? Number(buffer.readBigUInt64BE(pos + header + 24))
          : buffer.readUInt32BE(pos + header + 16)
        if (ts > 0 && dur > 0) {
          timescale = ts
          fromMdhd = Math.max(fromMdhd, Math.round((dur / ts) * 1000))
        }
      } else if (type === 'stts' && pos + header + 8 <= buffer.length) {
        const count = buffer.readUInt32BE(pos + header + 4)
        let samples = 0
        let cursor = pos + header + 8
        for (let n = 0; n < count && cursor + 8 <= boxEnd; n += 1) {
          const sampleCount = buffer.readUInt32BE(cursor)
          const sampleDelta = buffer.readUInt32BE(cursor + 4)
          samples += sampleCount * sampleDelta
          cursor += 8
        }
        if (timescale > 0 && samples > 0) {
          fromStts = Math.max(fromStts, Math.round((samples / timescale) * 1000))
        }
      }
      pos += size
    }
  }
  walk(0, end)
  const durationMs = Math.max(fromStts, fromMdhd)
  return durationMs > 0 ? durationMs : null
}

function parseOggBitstreamDurationMs(buffer) {
  if (buffer.length < 27) return null
  let rate = 0
  let lastGranule = 0
  let sawPage = false
  let offset = 0
  while (offset + 27 <= buffer.length) {
    if (buffer.subarray(offset, offset + 4).toString('ascii') !== 'OggS') break
    const granule = Number(buffer.readBigUInt64LE(offset + 6))
    const nseg = buffer[offset + 26]
    const tableStart = offset + 27
    if (tableStart + nseg > buffer.length) break
    let body = 0
    for (let i = 0; i < nseg; i += 1) body += buffer[tableStart + i]
    const headerType = buffer[offset + 5]
    const dataStart = tableStart + nseg
    if (!rate && headerType & 0x02 && dataStart + 16 <= buffer.length) {
      const mag = buffer.subarray(dataStart, dataStart + 8).toString('ascii')
      if (mag === 'OpusHead') rate = 48000
      else if (mag === '\x01vorbis') rate = buffer.readUInt32LE(dataStart + 12)
    }
    if (granule > 0) lastGranule = granule
    sawPage = true
    offset = dataStart + body
  }
  if (!sawPage || !rate || lastGranule <= 0) return null
  return Math.round((lastGranule / rate) * 1000)
}

function parseMpegBitstreamDurationMs(buffer) {
  let i = 0
  if (buffer.subarray(0, 3).toString('ascii') === 'ID3') {
    if (buffer.length < 10) return null
    const size = ((buffer[6] & 0x7f) << 21) | ((buffer[7] & 0x7f) << 14) | ((buffer[8] & 0x7f) << 7) | (buffer[9] & 0x7f)
    i = 10 + size
  }
  let ms = 0
  let frames = 0
  while (i + 4 < buffer.length && frames < 200000) {
    if (buffer[i] !== 0xff || (buffer[i + 1] & 0xe0) !== 0xe0) {
      i += 1
      continue
    }
    const verBits = (buffer[i + 1] >> 3) & 3
    const layerBits = (buffer[i + 1] >> 1) & 3
    const bitrateIdx = (buffer[i + 2] >> 4) & 0x0f
    const sampleIdx = (buffer[i + 2] >> 2) & 3
    const padding = (buffer[i + 2] >> 1) & 1
    if (verBits === 1 || layerBits === 0 || bitrateIdx === 0 || bitrateIdx === 15 || sampleIdx === 3) {
      i += 1
      continue
    }
    const versions = { 3: 1, 2: 2, 0: 25 }
    const version = versions[verBits]
    const layer = ({ 1: 3, 2: 2, 3: 1 })[layerBits]
    const rates = {
      1: [44100, 48000, 32000],
      2: [22050, 24000, 16000],
      25: [11025, 12000, 8000],
    }
    const sampleRate = rates[version][sampleIdx]
    const bitrateTable = {
      1: {
        1: [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
        2: [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
        3: [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
      },
      2: {
        1: [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
        2: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
        3: [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
      },
    }
    const vkey = version === 1 ? 1 : 2
    const bitrate = (bitrateTable[vkey][layer][bitrateIdx] || 0) * 1000
    if (!bitrate || !sampleRate) {
      i += 1
      continue
    }
    const samples = layer === 1 ? 384 : (layer === 3 && version !== 1 ? 576 : 1152)
    const bytes = layer === 1
      ? Math.floor((12 * bitrate) / sampleRate + padding) * 4
      : Math.floor((samples / 8 * bitrate) / sampleRate + padding)
    if (bytes < 4) {
      i += 1
      continue
    }
    ms += (samples / sampleRate) * 1000
    frames += 1
    i += bytes
  }
  return frames > 0 ? Math.round(ms) : null
}

function independentDurationMs(buffer, container) {
  if (container === 'webm') return parseWebmBitstreamDurationMs(buffer)
  if (container === 'mp4') return parseMp4BitstreamDurationMs(buffer)
  if (container === 'ogg') return parseOggBitstreamDurationMs(buffer)
  if (container === 'mpeg') return parseMpegBitstreamDurationMs(buffer)
  return null
}

function inspectChapterMedia(buffer, { mime } = {}) {
  const container = sniffContainer(buffer)
  if (!containerMatchesMime(container, mime)) {
    return {
      ok: false,
      statusCode: 400,
      error: 'This recording format cannot be saved.',
    }
  }
  const webm = container === 'webm' ? parseWebmBitstream(buffer) : null
  const durationMs = webm ? webm.durationMs : independentDurationMs(buffer, container)
  if (
    webm
    && mime.includes('video')
    && webm.videoTracks === 0
    && webm.audioTracks > 0
  ) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Video chapters need a video recording.',
    }
  }
  if (webm && mime.includes('audio') && webm.videoTracks > 0) {
    return {
      ok: false,
      statusCode: 400,
      error: 'Audio-only chapters cannot include video.',
    }
  }
  if (durationMs == null) {
    return {
      ok: false,
      statusCode: 400,
      error: 'This recording could not be read. It was not saved.',
    }
  }
  if (durationMs < 200) {
    return {
      ok: false,
      statusCode: 400,
      error: 'This recording is too short or could not be read.',
    }
  }
  if (durationMs > MAX_DURATION_MS) {
    return {
      ok: false,
      statusCode: 400,
      error: 'This recording is outside the five-minute limit.',
    }
  }
  return {
    ok: true,
    container,
    durationMs,
    parsedDuration: true,
    independent: true,
  }
}

module.exports = {
  sniffContainer,
  inspectChapterMedia,
  independentDurationMs,
  parseWebmBitstreamDurationMs,
  parseMp4BitstreamDurationMs,
  parseOggBitstreamDurationMs,
  parseMpegBitstreamDurationMs,
  parseWebmBitstream,
  containerMatchesMime,
}

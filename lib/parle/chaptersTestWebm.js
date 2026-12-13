function vint(value) {
  if (value < 0) throw new Error('vint')
  if (value < 0x7f) return Buffer.from([value | 0x80])
  if (value < 0x3fff) return Buffer.from([0x40 | (value >> 8), value & 0xff])
  if (value < 0x1fffff) return Buffer.from([0x20 | (value >> 16), (value >> 8) & 0xff, value & 0xff])
  return Buffer.from([0x10 | (value >> 24), (value >> 16) & 0xff, (value >> 8) & 0xff, value & 0xff])
}

function unsigned(value, width) {
  const buf = Buffer.alloc(width)
  for (let i = width - 1; i >= 0; i -= 1) {
    buf[i] = value & 0xff
    value = Math.floor(value / 256)
  }
  return buf
}

function el(idBytes, payload) {
  return Buffer.concat([Buffer.from(idBytes), vint(payload.length), payload])
}

function simpleBlock(relativeTicks) {
  const rel = Buffer.alloc(2)
  rel.writeInt16BE(relativeTicks)
  return el([0xa3], Buffer.concat([Buffer.from([0x81]), rel, Buffer.from([0x80, 0x01, 0x02, 0x03])]))
}

function trackEntry(number, type) {
  return el([0xae], Buffer.concat([
    el([0xd7], Buffer.from([number])),
    el([0x83], Buffer.from([type])),
  ]))
}

function voidEl(bytes) {
  if (bytes <= 0) return Buffer.alloc(0)
  return el([0xec], Buffer.alloc(bytes, 0))
}

function buildWebm({
  durationMs = 1500,
  includeDuration = false,
  extraBytes = 0,
  prefixPadBytes = 0,
  tracks = 'video',
} = {}) {
  const scale = el([0x2a, 0xd7, 0xb1], unsigned(1000000, 3))
  const duration = includeDuration
    ? el([0x44, 0x89], (() => {
      const buf = Buffer.alloc(8)
      buf.writeDoubleBE(durationMs, 0)
      return buf
    })())
    : Buffer.alloc(0)
  const info = el([0x15, 0x49, 0xa9, 0x66], Buffer.concat([scale, duration]))
  const tracksEl = el(
    [0x16, 0x54, 0xae, 0x6b],
    tracks === 'audio'
      ? trackEntry(1, 2)
      : Buffer.concat([trackEntry(1, 1), trackEntry(2, 2)]),
  )
  const clusterTc = Math.max(0, durationMs - 1)
  const cluster = el(
    [0x1f, 0x43, 0xb6, 0x75],
    Buffer.concat([
      el([0xe7], unsigned(clusterTc, clusterTc > 0xffff ? 3 : 2)),
      simpleBlock(0),
      extraBytes > 0 ? Buffer.alloc(extraBytes, 7) : Buffer.alloc(0),
    ]),
  )
  const segment = el(
    [0x18, 0x53, 0x80, 0x67],
    Buffer.concat([info, tracksEl, voidEl(prefixPadBytes), cluster]),
  )
  const ebml = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    vint(4),
    Buffer.from([0x42, 0x86, 0x81, 0x01]),
  ])
  return Buffer.concat([ebml, segment])
}

function truncatedWebm() {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.from([0x01, 0x02])])
}

function magicOnlyWebm() {
  return Buffer.concat([Buffer.from([0x1a, 0x45, 0xdf, 0xa3]), Buffer.alloc(64, 1)])
}

module.exports = {
  buildWebm,
  truncatedWebm,
  magicOnlyWebm,
}

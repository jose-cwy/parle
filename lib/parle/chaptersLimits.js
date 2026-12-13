const CHAPTERS_MAX_SECONDS = 5 * 60
const CHAPTERS_DURATION_SLACK_MS = 2000
// Development/abuse safeguards only — not the commercial free-tier policy.
const CHAPTERS_MAX_BYTES = Number(process.env.CHAPTERS_MAX_BYTES) > 1024
  ? Number(process.env.CHAPTERS_MAX_BYTES)
  : 80 * 1024 * 1024
const CHAPTERS_MAX_PER_USER = Number(process.env.CHAPTERS_MAX_PER_USER) > 0
  ? Number(process.env.CHAPTERS_MAX_PER_USER)
  : 30
const CHAPTERS_MAX_ACCOUNT_BYTES = Number(process.env.CHAPTERS_MAX_ACCOUNT_BYTES) > 1024
  ? Number(process.env.CHAPTERS_MAX_ACCOUNT_BYTES)
  : 100 * 1024 * 1024
const CHAPTERS_TITLE_MAX = 80
const CHAPTERS_THUMB_MAX_BYTES = 256 * 1024
const CHAPTERS_THUMB_MIME = ['image/jpeg', 'image/jpg', 'image/webp', 'image/png']

const CHAPTERS_ALLOWED_MIME = [
  'video/webm',
  'video/mp4',
  'audio/webm',
  'audio/mp4',
  'audio/mpeg',
  'audio/ogg',
]

function normalizeChapterMime(value) {
  const raw = String(value || '').split(';')[0].trim().toLowerCase()
  if (!raw) return ''
  if (CHAPTERS_ALLOWED_MIME.includes(raw)) return raw
  if (raw.startsWith('video/webm')) return 'video/webm'
  if (raw.startsWith('audio/webm')) return 'audio/webm'
  return ''
}

function normalizeThumbMime(value) {
  const raw = String(value || '').split(';')[0].trim().toLowerCase()
  if (raw === 'image/jpg') return 'image/jpeg'
  if (CHAPTERS_THUMB_MIME.includes(raw)) return raw === 'image/jpg' ? 'image/jpeg' : raw
  return ''
}

function thumbLooksValid(buffer, mime) {
  if (!buffer || buffer.length < 12) return false
  if (mime === 'image/jpeg') return buffer[0] === 0xff && buffer[1] === 0xd8
  if (mime === 'image/png') {
    return buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47
  }
  if (mime === 'image/webp') {
    return buffer.subarray(0, 4).toString('ascii') === 'RIFF'
      && buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  }
  return false
}

function chaptersDurationAllowed(durationMs) {
  const ms = Number(durationMs)
  if (!Number.isFinite(ms) || ms < 200) return false
  return ms <= CHAPTERS_MAX_SECONDS * 1000 + CHAPTERS_DURATION_SLACK_MS
}

module.exports = {
  CHAPTERS_MAX_SECONDS,
  CHAPTERS_DURATION_SLACK_MS,
  CHAPTERS_MAX_BYTES,
  CHAPTERS_MAX_PER_USER,
  CHAPTERS_MAX_ACCOUNT_BYTES,
  CHAPTERS_TITLE_MAX,
  CHAPTERS_THUMB_MAX_BYTES,
  CHAPTERS_THUMB_MIME,
  CHAPTERS_ALLOWED_MIME,
  normalizeThumbMime,
  thumbLooksValid,
  normalizeChapterMime,
  chaptersDurationAllowed,
}

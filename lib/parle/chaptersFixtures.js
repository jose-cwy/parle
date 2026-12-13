/**
 * Development-only visual fixtures for Chapters.
 * Never persisted. Never treated as owner recordings.
 */
export const CHAPTERS_FIXTURE_SOURCE = 'development-fixture'

export const CHAPTERS_DEVELOPMENT_FIXTURES = [
  {
    id: 'fixture-after-the-call',
    synthetic: true,
    source: CHAPTERS_FIXTURE_SOURCE,
    mode: 'video',
    title: 'After the call',
    recordedAt: '2026-12-11T21:14:00.000Z',
    durationSec: 94,
    previewHue: 262,
  },
  {
    id: 'fixture-quiet-morning',
    synthetic: true,
    source: CHAPTERS_FIXTURE_SOURCE,
    mode: 'audio',
    title: 'Quiet morning',
    recordedAt: '2026-12-09T08:06:00.000Z',
    durationSec: 187,
    previewHue: 228,
  },
  {
    id: 'fixture-same-day-later',
    synthetic: true,
    source: CHAPTERS_FIXTURE_SOURCE,
    mode: 'video',
    title: '',
    recordedAt: '2026-12-11T23:41:00.000Z',
    durationSec: 41,
    previewHue: 280,
  },
  {
    id: 'fixture-last-week',
    synthetic: true,
    source: CHAPTERS_FIXTURE_SOURCE,
    mode: 'video',
    title: 'A version of me I needed',
    recordedAt: '2026-12-04T18:22:00.000Z',
    durationSec: 268,
    previewHue: 245,
  },
]

export function isChaptersFixturePreviewQuery(query) {
  const value = Array.isArray(query?.preview) ? query.preview[0] : query?.preview
  return value === '1' || value === 'fixtures'
}

export function chaptersFixturesAllowed() {
  return process.env.NODE_ENV !== 'production'
}

export function formatChapterClock(iso) {
  const date = new Date(iso)
  if (Number.isNaN(date.getTime())) return { dateLabel: '', timeLabel: '' }
  return {
    dateLabel: date.toLocaleDateString(undefined, {
      weekday: 'short',
      month: 'short',
      day: 'numeric',
    }),
    timeLabel: date.toLocaleTimeString(undefined, {
      hour: 'numeric',
      minute: '2-digit',
    }),
  }
}

export function groupChaptersByMonth(items) {
  const groups = []
  const index = new Map()
  for (const item of items) {
    const date = new Date(item.recordedAt)
    const key = Number.isNaN(date.getTime())
      ? 'unknown'
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`
    if (!index.has(key)) {
      const group = {
        key,
        label: Number.isNaN(date.getTime())
          ? 'Earlier'
          : date.toLocaleDateString(undefined, { month: 'long', year: 'numeric' }),
        items: [],
      }
      index.set(key, group)
      groups.push(group)
    }
    index.get(key).items.push(item)
  }
  return groups
}

export function formatChapterDuration(seconds) {
  const total = Math.max(0, Math.round(Number(seconds) || 0))
  const m = Math.floor(total / 60)
  const s = total % 60
  return `${m}:${String(s).padStart(2, '0')}`
}

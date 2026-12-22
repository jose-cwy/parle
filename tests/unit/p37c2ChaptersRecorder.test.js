import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'fs'
import path from 'path'
import { fileURLToPath } from 'url'
import {
  CHAPTERS_MAX_SECONDS,
  chaptersHasUnsavedCapture,
  chaptersHideAction,
  chaptersMediaSupported,
  chaptersPauseSupported,
  mapChaptersMediaError,
  mediaConstraintsForMode,
  pickChaptersMime,
  resolveChaptersMaxSeconds,
} from '../../lib/parle/chaptersRecorder.js'

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..')

test('video constraints include camera and microphone; audio-only does not request video', () => {
  const video = mediaConstraintsForMode('video')
  const audio = mediaConstraintsForMode('audio')
  assert.equal(video.audio, true)
  assert.equal(Boolean(video.video), true)
  assert.equal(audio.audio, true)
  assert.equal(audio.video, false)
})

test('max duration is five minutes and production ignores test query overrides', () => {
  assert.equal(CHAPTERS_MAX_SECONDS, 300)
  assert.equal(resolveChaptersMaxSeconds({ maxSeconds: '3' }, 'production'), 300)
  assert.equal(resolveChaptersMaxSeconds({ maxSeconds: '3' }, 'development'), 3)
})

test('hiding the page finishes an active recording and releases an unused preview', () => {
  assert.equal(chaptersHideAction('recording'), 'finish')
  assert.equal(chaptersHideAction('paused'), 'finish')
  assert.equal(chaptersHideAction('preview'), 'release')
  assert.equal(chaptersHideAction('requesting'), 'release')
  assert.equal(chaptersHideAction('review'), 'none')
  assert.equal(chaptersHideAction('idle'), 'none')
})

test('permission and unsupported errors are mapped without leaking internals', () => {
  const denied = mapChaptersMediaError({ name: 'NotAllowedError' })
  assert.equal(denied.kind, 'permission')
  assert.match(denied.message, /not granted/i)
  const missing = mapChaptersMediaError({ name: 'NotFoundError' })
  assert.equal(missing.kind, 'unavailable')
  const bad = mapChaptersMediaError({ name: 'SecurityError' })
  assert.equal(bad.kind, 'unsupported')
})

test('pause support and mime picking degrade safely', () => {
  assert.equal(chaptersPauseSupported(null), false)
  assert.equal(chaptersPauseSupported({ pause() {}, resume() {} }), true)
  assert.equal(pickChaptersMime('video', { isTypeSupported: () => false }), '')
  assert.equal(
    pickChaptersMime('audio', { isTypeSupported: (type) => type === 'audio/webm' }),
    'audio/webm',
  )
})

test('unsaved capture phases are recording, paused, and review only', () => {
  assert.equal(chaptersHasUnsavedCapture('preview'), false)
  assert.equal(chaptersHasUnsavedCapture('recording'), true)
  assert.equal(chaptersHasUnsavedCapture('paused'), true)
  assert.equal(chaptersHasUnsavedCapture('review'), true)
  assert.equal(chaptersHasUnsavedCapture('idle'), false)
  assert.equal(chaptersHasUnsavedCapture('review', 'saving'), true)
})

test('Chapters recording is local-only and independent of AI', () => {
  const ui = fs.readFileSync(path.join(root, 'components/parle/ParleChapters.js'), 'utf8')
  const hook = fs.readFileSync(path.join(root, 'lib/parle/useChaptersRecorder.js'), 'utf8')
  assert.match(hook, /getUserMedia/)
  assert.match(hook, /MediaRecorder/)
  assert.match(ui, /\/api\/chapters/)
  assert.doesNotMatch(hook, /fetch\(/)
  assert.doesNotMatch(hook, /transcri/)
  assert.doesNotMatch(ui, /transcri/)
  assert.doesNotMatch(ui, /\/api\/chat/)
  assert.match(ui, /never saved to your account/)
  assert.match(ui, /Nothing is being recorded yet/)
  assert.equal(chaptersMediaSupported({ navigator: {}, MediaRecorder: undefined }), false)
})

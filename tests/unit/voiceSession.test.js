import test from 'node:test'
import assert from 'node:assert/strict'
import {
  applyRecognition,
  applyServerSegment,
  beginClose,
  cancelListening,
  createVoiceSession,
  displayedTranscript,
  editTranscript,
  failListening,
  finishListening,
  formatElapsed,
  pauseListening,
  readSpeechResults,
  recognitionEnded,
  recognitionLang,
  resumeListening,
  startListening,
  startRequesting,
  confirmListening,
  noteNoSpeech,
  startTranscribing,
  takeSend,
  tickElapsed,
  voiceConversationKey,
} from '../../lib/parle/voiceSession.js'
function listeningSession() {
  return startListening(createVoiceSession({ maxChars: 40, maxMs: 1000 }), {
    snapshot: 'hello',
  })
}

test('pause keeps transcript and does not send', () => {
  let session = applyRecognition(listeningSession(), {
    finals: ['I miss them'],
    interim: ' tonight',
  })
  session = pauseListening(session)
  assert.equal(session.status, 'paused')
  assert.equal(displayedTranscript(session), 'hello I miss them tonight')
  const pausedSend = takeSend(session)
  assert.equal(pausedSend.accepted, false)
  session = finishListening(session)
  const sent = takeSend(session)
  assert.equal(sent.accepted, true)
  assert.equal(sent.text, 'hello I miss them tonight')
})

test('silence restart flag does not submit', () => {
  let session = applyRecognition(listeningSession(), { finals: ['wait'] })
  session = recognitionEnded(session)
  assert.equal(session.status, 'listening')
  assert.equal(session.needsRestart, true)
  assert.equal(displayedTranscript(session), 'hello wait')
})

test('resume after pause keeps committed words', () => {
  let session = applyRecognition(listeningSession(), { finals: ['first part'] })
  session = pauseListening(session)
  session = resumeListening(session)
  session = applyRecognition(session, { finals: ['second part'] })
  assert.equal(displayedTranscript(session), 'hello first part second part')
})

test('cancel restores the snapshot', () => {
  let session = applyRecognition(listeningSession(), { finals: ['should vanish'] })
  session = cancelListening(session)
  assert.equal(session.status, 'idle')
  assert.equal(displayedTranscript(session), '')
})

test('consecutive voice sends stay independent', () => {
  const texts = ['first voice', 'second voice', 'third voice']
  let session = createVoiceSession()
  const sent = texts.map((text) => {
    session = startListening(session)
    session = applyRecognition(session, { finals: [text] })
    session = finishListening(session)
    const result = takeSend(session)
    session = result.session
    return result.text
  })
  assert.deepEqual(sent, texts)
})

test('finish then edit then send once', () => {
  let session = applyRecognition(listeningSession(), { finals: ['draft this'] })
  session = finishListening(session)
  session = editTranscript(session, 'draft this, then send')
  const first = takeSend(session)
  const second = takeSend(first.session)
  assert.equal(first.accepted, true)
  assert.equal(first.text, 'draft this, then send')
  assert.equal(second.accepted, false)
})

test('transcription failure keeps the draft', () => {
  let session = applyRecognition(listeningSession(), { finals: ['keep me'] })
  session = failListening(session, { message: 'network', keepDraft: true })
  assert.equal(session.status, 'reviewing')
  assert.equal(displayedTranscript(session), 'hello keep me')
})

test('elapsed limit moves to review without sending', () => {
  let session = startListening(createVoiceSession({ maxMs: 500, maxChars: 80 }))
  session = tickElapsed(session, { deltaMs: 500 })
  assert.equal(session.status, 'reviewing')
  assert.match(session.warning, /limit/)
})

test('formatElapsed is mm:ss', () => {
  assert.equal(formatElapsed(0), '0:00')
  assert.equal(formatElapsed(65000), '1:05')
})

test('permission failure with only a typed snapshot does not enter review', () => {
  let session = startListening(createVoiceSession(), { snapshot: 'typed draft' })
  session = failListening(session, { message: 'Microphone access needed. Check your browser settings.' })
  assert.equal(session.status, 'error')
  assert.equal(displayedTranscript(session), '')
  assert.equal(session.snapshot, 'typed draft')
  assert.equal(takeSend(session).accepted, false)
})

test('requesting does not auto-send and confirmListening becomes listening', () => {
  let session = startRequesting(createVoiceSession(), { snapshot: 'typed' })
  assert.equal(session.status, 'requesting')
  assert.equal(takeSend(session).accepted, false)
  session = confirmListening(session)
  assert.equal(session.status, 'listening')
  session = applyRecognition(session, { finals: ['spoken'], generation: session.generation })
  assert.equal(displayedTranscript(session), 'typed spoken')
})

test('stale generation callbacks cannot rewrite another capture', () => {
  let session = applyRecognition(listeningSession(), { finals: ['keep me'] })
  const oldGeneration = session.generation
  session = startListening(session, { snapshot: '' })
  session = applyRecognition(session, { finals: ['from other chat'], generation: oldGeneration })
  assert.equal(displayedTranscript(session), '')
})

test('no-speech keeps listening without sending', () => {
  let session = applyRecognition(listeningSession(), { finals: ['wait'] })
  session = noteNoSpeech(session)
  assert.equal(session.status, 'listening')
  assert.match(session.notice, /Pause is fine/)
  assert.equal(takeSend(session).accepted, false)
})

test('listening never auto-sends', () => {
  const session = applyRecognition(listeningSession(), { finals: ['not yet'] })
  const sent = takeSend(session)
  assert.equal(sent.accepted, false)
  assert.equal(session.status, 'listening')
})

test('duplicate consecutive finals are not appended twice', () => {
  let session = applyRecognition(listeningSession(), { finals: ['I miss them'] })
  session = applyRecognition(session, { finals: ['I miss them'] })
  assert.equal(displayedTranscript(session), 'hello I miss them')
})

test('cumulative speech results replace the engine segment instead of duplicating it', () => {
  let session = applyRecognition(listeningSession(), { finals: ['I thought I was'] })
  session = applyRecognition(session, { finals: ['I thought I was doing better'] })
  assert.equal(displayedTranscript(session), 'hello I thought I was doing better')
})

test('readSpeechResults rebuilds finals from the full results list', () => {
  const results = [
    [{ transcript: 'I thought I was' }],
    [{ transcript: ' doing better' }],
  ]
  results[0].isFinal = true
  results[1].isFinal = false
  const read = readSpeechResults(results)
  assert.deepEqual(read.finals, ['I thought I was'])
  assert.equal(read.interim, ' doing better')
})

test('Done close keeps late finals and stays on review', () => {
  let session = applyRecognition(listeningSession(), { finals: ['I miss them'], interim: ' tonight' })
  session = beginClose(session)
  session = applyRecognition(session, { finals: ['I miss them tonight'] })
  session = finishListening(session)
  assert.equal(session.status, 'reviewing')
  assert.equal(displayedTranscript(session), 'hello I miss them tonight')
})

test('empty Done stays on review with recovery copy instead of resetting', () => {
  const session = finishListening(startListening(createVoiceSession()))
  assert.equal(session.status, 'reviewing')
  assert.match(session.error, /Nothing was captured/)
})

test('stale recognition errors after close do not leave review', () => {
  let session = applyRecognition(listeningSession(), { finals: ['keep this'] })
  session = beginClose(session)
  session = finishListening(session)
  session = failListening(session, { message: 'audio-capture', keepDraft: true })
  assert.equal(session.status, 'reviewing')
  assert.equal(displayedTranscript(session), 'hello keep this')
})

test('recognition language prefers en-US over unsupported locales', () => {
  assert.equal(recognitionLang({ navigator: { language: 'en-SG' } }), 'en-US')
  assert.equal(recognitionLang({ navigator: { language: 'en-GB' } }), 'en-GB')
  assert.equal(recognitionLang({ navigator: { language: 'zh-SG' } }), 'en-US')
})

test('continue talking after edit appends to the edited transcript', () => {
  let session = applyRecognition(listeningSession(), { finals: ['first take'] })
  session = finishListening(session)
  session = editTranscript(session, 'edited first take')
  session = resumeListening(session)
  session = applyRecognition(session, { finals: ['and more'] })
  assert.equal(displayedTranscript(session), 'edited first take and more')
})

test('server transcript replaces the live segment and keeps the edited base', () => {
  let session = startListening(createVoiceSession(), { snapshot: 'typed draft' })
  session = applyRecognition(session, { finals: ['rough live words'] })
  session = startTranscribing(session)
  session = applyServerSegment(session, 'clear spoken words')
  assert.equal(session.status, 'reviewing')
  assert.equal(displayedTranscript(session), 'typed draft clear spoken words')
})

test('empty server transcript keeps the browser draft', () => {
  let session = applyRecognition(listeningSession(), { finals: ['keep live'] })
  session = startTranscribing(session)
  session = applyServerSegment(session, '')
  assert.equal(displayedTranscript(session), 'hello keep live')
})

test('Done then engine end keeps engineBase so late cumulative finals do not duplicate', () => {
  let session = applyRecognition(listeningSession(), { finals: ['I thought I was'] })
  session = beginClose(session)
  session = recognitionEnded(session)
  assert.equal(session.engineBase, 'hello')
  session = applyRecognition(session, { finals: ['I thought I was doing better'] })
  session = finishListening(session)
  assert.equal(session.status, 'reviewing')
  assert.equal(displayedTranscript(session), 'hello I thought I was doing better')
})

test('late partial results after Done do not wipe earlier finals', () => {
  let session = applyRecognition(listeningSession(), { finals: ['I thought I was doing better'] })
  session = beginClose(session)
  session = recognitionEnded(session)
  session = applyRecognition(session, { finals: ['doing better'] })
  session = finishListening(session)
  assert.equal(displayedTranscript(session), 'hello I thought I was doing better')
})

test('empty recognition error while closing stays on review instead of idle home', () => {
  let session = beginClose(startListening(createVoiceSession()))
  session = failListening(session, { message: 'aborted', keepDraft: true })
  assert.equal(session.status, 'reviewing')
  assert.match(session.error, /Nothing was captured/)
})

test('live session ids do not look like a conversation switch', () => {
  assert.equal(voiceConversationKey(null), 'live')
  assert.equal(voiceConversationKey('current-live'), 'live')
  assert.equal(voiceConversationKey('archive-9'), 'archive-9')
})

test('Send is rejected while closing or transcribing and accepted in review', () => {
  let closing = applyRecognition(listeningSession(), { finals: ['wait for review'] })
  closing = beginClose(closing)
  assert.equal(takeSend(closing).accepted, false)
  const transcribing = startTranscribing(closing)
  assert.equal(takeSend(transcribing).accepted, false)
  const reviewed = finishListening(closing)
  const sent = takeSend(reviewed)
  assert.equal(sent.accepted, true)
  assert.equal(sent.text, 'hello wait for review')
})

test('requesting and listening cannot submit', () => {
  const requesting = startRequesting(createVoiceSession(), { snapshot: 'typed' })
  assert.equal(takeSend(requesting).accepted, false)
  const listening = confirmListening(requesting)
  assert.equal(takeSend(listening).accepted, false)
})

test('retryable transcription failure keeps the draft', () => {
  let session = applyRecognition(listeningSession(), { finals: ['still here'] })
  session = failListening(session, { message: 'network', keepDraft: true, retryable: true })
  assert.equal(session.status, 'reviewing')
  assert.equal(session.retryable, true)
  assert.equal(displayedTranscript(session), 'hello still here')
})


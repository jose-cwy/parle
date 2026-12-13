const fs = require('fs')
const path = require('path')
const test = require('node:test')
const assert = require('node:assert/strict')

test('Canvas loading uses three animated dots, not Thinking text or extra logos', () => {
  const v2 = fs.readFileSync(path.join(__dirname, '../../components/haven/HavenChatV2.js'), 'utf8')
  const css = fs.readFileSync(path.join(__dirname, '../../styles/parle-canvas.css'), 'utf8')
  const dots = fs.readFileSync(
    path.join(__dirname, '../../components/haven/canvas/ReplyGeneratingDots.js'),
    'utf8',
  )
  const focus = fs.readFileSync(path.join(__dirname, '../../components/haven/canvas/CanvasFocus.js'), 'utf8')
  const home = fs.readFileSync(path.join(__dirname, '../../components/haven/VoiceListenSession.js'), 'utf8')
  assert.match(v2, /ReplyGeneratingDots/)
  assert.doesNotMatch(v2, /Thinking\.\.\./)
  assert.doesNotMatch(v2, /<ThinkingWave/)
  assert.doesNotMatch(v2, /FlowingWave/)
  assert.doesNotMatch(focus, /FlowingWave/)
  assert.doesNotMatch(home, /FlowingWave/)
  assert.match(dots, /Generating a reply/)
  assert.match(css, /parle-reply-dot-bounce/)
  assert.match(css, /prefers-reduced-motion: reduce/)
  assert.match(home, /Thinking\.\.\./)
})

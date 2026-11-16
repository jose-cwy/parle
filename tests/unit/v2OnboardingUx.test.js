const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '../..')

test('V2 docks onboarding above the composer after the first completed reply', () => {
  const chat = fs.readFileSync(path.join(root, 'components/haven/HavenChatV2.js'), 'utf8')
  const sheet = fs.readFileSync(path.join(root, 'components/haven/OnboardingSheet.js'), 'utf8')
  const css = fs.readFileSync(path.join(root, 'styles/parle-chat.css'), 'utf8')

  assert.match(chat, /shouldShowOnboardingAfterReply/)
  assert.match(chat, /sent === true && shouldShowOnboardingAfterReply/)
  assert.match(chat, /requestAssistantReply\([\s\S]*return true/s)
  assert.match(chat, /<OnboardingSheet[\s\S]*docked/)
  assert.match(chat, /parle-chat-main__bottom-inner/)
  assert.match(chat, /typeof pending !== 'object'/)
  assert.doesNotMatch(
    chat.slice(chat.indexOf('return (')),
    /<OnboardingSheet[\s\S]*\/>\s*<div className="parle-chat-main__bottom-fixed"/,
  )

  assert.match(sheet, /docked = false/)
  assert.match(sheet, /event\.key !== 'Escape'/)
  assert.match(sheet, /docked \? null/)

  assert.match(css, /\.parle-onboarding--docked/)
  assert.match(css, /\.parle-onboarding--docked \.parle-onboarding__backdrop \{\s*display: none/s)
  assert.match(css, /:has\(\.parle-onboarding--docked\.parle-onboarding--open\)/)
})

test('V2 onboarding still persists only after an explicit choice', () => {
  const chat = fs.readFileSync(path.join(root, 'components/haven/HavenChatV2.js'), 'utf8')
  const persistIndex = chat.indexOf('async function completeOnboarding')
  const sendIndex = chat.indexOf('const shouldShowOnboardingAfterReply')
  assert.ok(persistIndex > 0 && sendIndex > 0)
  const persistFn = chat.slice(persistIndex, persistIndex + 900)
  assert.match(persistFn, /saveGuestOnboarding\(reason\)/)
  assert.match(persistFn, /\/api\/user\/onboarding/)
  assert.doesNotMatch(chat.slice(sendIndex, sendIndex + 700), /saveGuestOnboarding/)
  assert.doesNotMatch(chat.slice(sendIndex, sendIndex + 700), /\/api\/user\/onboarding/)
})

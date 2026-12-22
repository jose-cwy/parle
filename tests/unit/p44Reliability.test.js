const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '..', '..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('RequireAuth keeps a branded shell instead of blanking protected routes', () => {
  const src = read('components/RequireAuth.js')
  assert.match(src, /ParleRouteShell/)
  assert.doesNotMatch(src, /if \(!ready\) return null/)
  assert.match(src, /sameVerifiedUser/)
})

test('chat page mounts HavenChatV2 without an empty status gate', () => {
  const src = read('pages/chat.js')
  assert.match(src, /HavenChatV2/)
  assert.doesNotMatch(src, /parle-chat-layout parle-chat-layout--canvas" aria-busy="true"/)
})

test('route progress appears immediately for navigation feedback', () => {
  const provider = read('components/TopProgressProvider.js')
  const progress = read('lib/topProgress.js')
  const bar = read('components/TopProgressBar.js')
  assert.match(provider, /},\s*0\)/)
  assert.match(progress, /SHOW_DELAY_MS = 0/)
  assert.match(bar, /data-parle-nav-feedback/)
})

test('chat session expiry and failed-send copy stay honest', () => {
  const chat = read('components/haven/HavenChatV2.js')
  assert.match(chat, /sessionEnded/)
  assert.match(read('components/haven/ParleChatSidebarV2.js'), /!sessionEnded/)
  assert.match(chat, /hadAuthSession/)
  assert.match(chat, /Your message is still here/)
  assert.doesNotMatch(chat, /Your message is saved — try again/)
  const input = read('components/haven/ChatInputBar.js')
  assert.match(input, /if \(accepted === false\)/)
})

test('guest crisis replies are not blocked by the daily guest cap', () => {
  const guest = read('pages/api/chat/guest-send.js')
  const crisisAt = guest.indexOf('containsCrisisLanguage(previewText)')
  const processingAt = guest.indexOf('getProcessingBlock(req, { sessionToken: trainingSessionToken })')
  const burstAt = guest.indexOf("checkRateLimit(req, { tier: 'guestChat' })")
  const abuseAt = guest.indexOf('await runChatAbuseChecks')
  assert.ok(crisisAt > 0 && processingAt > crisisAt && burstAt > crisisAt && abuseAt > crisisAt)
  const chat = read('components/haven/HavenChatV2.js')
  assert.match(chat, /containsCrisisLanguage\(v\)/)
  const policy = read('lib/parle/conversationSendPolicy.js')
  assert.match(policy, /const crisis = containsCrisisLanguage\(messageCheck\.text\)/)
  assert.match(policy, /crisis \? \{ allowed: true \}/)
  const send = read('pages/api/chat/send.js')
  const sendCrisisAt = send.indexOf('containsCrisisLanguage(previewText)')
  const sendAbuseAt = send.indexOf('await runChatAbuseChecks')
  assert.ok(sendCrisisAt > 0 && sendAbuseAt > sendCrisisAt)
  assert.match(send, /validateChatMessageInput\(text\)/)
  assert.match(guest, /persistGuestCrisisOnce/)
  assert.match(send, /persistLegacyCrisisOnce/)
})

test('quotes and journal show branded loading instead of a blank page', () => {
  assert.match(read('components/haven/HavenQuotes.js'), /Opening quotes/)
  assert.match(read('components/haven/HavenJournal.js'), /Opening past writing/)
  assert.match(read('lib/hooks/useSavedQuote.js'), /if \(!saveRes\.ok\) return false/)
  assert.match(read('lib/hooks/useSavedQuote.js'), /if \(!res\.ok\) return false/)
})

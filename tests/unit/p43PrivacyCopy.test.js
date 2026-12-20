const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

function read(rel) {
  return fs.readFileSync(path.join(__dirname, '../..', rel), 'utf8')
}

test('guest consent no longer claims anonymised training use', () => {
  const banner = read('components/haven/GuestConsentBanner.js')
  assert.doesNotMatch(banner, /Anonymised chats may be used to improve our AI/)
  assert.doesNotMatch(banner, /We never sell your data/)
  assert.match(banner, /AI provider/)
  assert.match(banner, /does\s+not remove every server record/)
  assert.match(banner, /href="\/privacy"/)
})

test('privacy surfaces distinguish local guest history from server processing', () => {
  const note = read('components/haven/canvas/PrivacySpaceNote.js')
  const guest = read('components/haven/canvas/GuestPrivacyNote.js')
  const privacy = read('data/privacyContent.js')
  const terms = read('data/safetyAgreementContent.js')
  for (const src of [note, guest, privacy, terms]) {
    assert.doesNotMatch(src, /Anonymised/)
    assert.doesNotMatch(src, /improve our AI/)
    assert.doesNotMatch(src, /never sell/)
  }
  assert.match(note, /not anonymous/)
  assert.match(privacy, /does not currently run a verified model-training pipeline/)
  assert.match(privacy, /has not defined an automatic expiry or cleanup period/)
  assert.match(privacy, /Zero Data Retention/)
  assert.match(privacy, /guaranteed on-device/)
  assert.match(terms, /Privacy notice/)
})

test('deletion copy does not promise complete erasure', () => {
  const conversation = read('components/haven/canvas/DeleteConversationDialog.js')
  const account = read('components/haven/ParleSettings.js')
  assert.doesNotMatch(conversation, /permanently deleted/)
  assert.doesNotMatch(conversation, /Permanently remove both/)
  assert.match(conversation, /removed from your chat list/)
  assert.match(conversation, /removed from this browser/)
  assert.match(read('components/auth/AuthCard.js'), /No public feed/)
  assert.doesNotMatch(read('components/auth/AuthCard.js'), /Your thoughts stay private/)
  assert.doesNotMatch(read('components/landing/LandingHowItWorks.js'), /Never sold for ads/)
  assert.doesNotMatch(read('components/haven/HavenJournal.js'), /permanently remove/)
  assert.doesNotMatch(read('components/haven/HavenJournal.js'), /cannot be undone/)
  assert.doesNotMatch(read('components/haven/LockedEntryPanel.js'), /cannot be undone/)
  assert.match(read('components/haven/HavenJournal.js'), /outside that deletion/)
  assert.match(read('data/privacyContent.js'), /Deleting a guest conversation removes the local browser copy/)
  assert.match(read('data/privacyContent.js'), /cannot be reopened in the app/)
  assert.match(read('data/privacyContent.js'), /Remembered notes extracted earlier are not removed/)
  assert.match(account, /Guest chats left in a browser/)
  assert.doesNotMatch(account, /Delete forever/)
  assert.match(account, /href="\/privacy"/)
})

test('guest training schema is not mutated during ordinary requests', () => {
  const src = read('lib/parle/guestTrainingDb.js')
  assert.doesNotMatch(src, /CREATE TABLE IF NOT EXISTS anonymous_sessions/)
  assert.doesNotMatch(src, /ALTER TABLE anonymous_messages/)
})

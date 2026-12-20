const test = require('node:test')
const assert = require('node:assert/strict')
const {
  greetingDisplayName,
  chosenDisplayName,
  accountLabel,
} = require('../../lib/parle/displayName')

test('email-derived preferred names are not used as greetings', () => {
  assert.equal(
    greetingDisplayName({ email: 'testuser_guest_empty@parle.test', preferred_name: 'testuser_guest_empty' }),
    null,
  )
  assert.equal(chosenDisplayName({ email: 'a@b.c', preferred_name: 'Avery' }), 'Avery')
  assert.equal(greetingDisplayName({ email: 'a@b.c', preferred_name: 'avery lane' }), 'Avery Lane')
  assert.equal(greetingDisplayName({ email: 'a@b.c', preferred_name: '' }), null)
  assert.equal(accountLabel({ email: 'a@b.c', preferred_name: 'a' }), 'You')
  assert.equal(accountLabel({ email: 'a@b.c', preferred_name: 'Maya' }), 'Maya')
  assert.equal(
    greetingDisplayName({
      email: 'testuser_guest_empty@parle.test',
      preferred_name: 'testuser_guest_empty',
      preferred_name_source: 'settings',
    }),
    'Testuser_guest_empty',
  )
  assert.equal(
    greetingDisplayName({
      email: 'Maya@parle.test',
      preferred_name: 'maya',
      preferred_name_source: 'settings',
    }),
    'Maya',
  )
})

test('preferred-name API does not mutate schema during ordinary requests', () => {
  const fs = require('node:fs')
  const path = require('node:path')
  const source = fs.readFileSync(path.join(__dirname, '../../pages/api/auth/preferred-name.js'), 'utf8')
  assert.equal(/ALTER TABLE/i.test(source), false)
  const migration = fs.readFileSync(path.join(__dirname, '../../database/migrations/0019_preferred_name_source.sql'), 'utf8')
  assert.match(migration, /preferred_name_source/)
})

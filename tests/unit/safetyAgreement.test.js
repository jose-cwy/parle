const test = require('node:test')
const assert = require('node:assert/strict')

test('safety agreement lists current crisis resources and not retired contacts', async () => {
  const { safetyAgreementSections } = await import('../../data/safetyAgreementContent.js')
  const { TERMS_VERSION } = require('../../lib/termsVersion')
  const emergency = safetyAgreementSections.find((s) => s.id === 'emergency')
  const body = (emergency?.body || []).join('\n')
  assert.match(TERMS_VERSION, /v4-2026-11/)
  assert.match(body, /1767/)
  assert.match(body, /1771/)
  assert.match(body, /6669 1771/)
  assert.match(body, /995/)
  assert.match(body, /local emergency/)
  assert.match(body, /outside Singapore/i)
  assert.doesNotMatch(body, /6389 2222/)
  assert.doesNotMatch(body, /chat\.mentalhealth\.sg/)
})

test('register terms gate uses the current TERMS_VERSION', () => {
  const fs = require('fs')
  const path = require('path')
  const src = fs.readFileSync(path.join(__dirname, '../../pages/register.js'), 'utf8')
  assert.match(src, /TERMS_VERSION/)
  assert.match(src, /REGISTER_TERMS_SESSION_KEY/)
})

test('stale terms cookie is not accepted after TERMS_VERSION bump', () => {
  process.env.JWT_SECRET = process.env.JWT_SECRET || 'dev_secret_change_me'
  const jwt = require('jsonwebtoken')
  const { TERMS_VERSION, getTermsAcceptanceFromReq } = require('../../lib/auth')
  const stale = jwt.sign(
    { type: 'terms_acceptance', version: 'heartstrings-safety-v3-2026-07' },
    process.env.JWT_SECRET,
    { expiresIn: '1d' },
  )
  const current = jwt.sign(
    { type: 'terms_acceptance', version: TERMS_VERSION },
    process.env.JWT_SECRET,
    { expiresIn: '1d' },
  )
  assert.equal(
    getTermsAcceptanceFromReq({ headers: { cookie: `hs_terms_accept=${stale}` } }),
    null,
  )
  assert.equal(
    getTermsAcceptanceFromReq({ headers: { cookie: `hs_terms_accept=${current}` } }).version,
    TERMS_VERSION,
  )
})

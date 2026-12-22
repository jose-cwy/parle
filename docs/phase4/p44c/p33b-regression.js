#!/usr/bin/env node
/**
 * Reseed the independent P3.3b living-profile fixture and confirm tombstone state
 * can be inspected after the Settings deletion journey.
 */
const fs = require('fs')
const path = require('path')
const {
  seedP33bLivingProfile,
  loadStoredP33bProfile,
} = require('../../../tests/e2e/helpers/seedP33bLivingProfile')

async function main() {
  const fixture = await seedP33bLivingProfile()
  const stored = await loadStoredP33bProfile(fixture.userId)
  const out = {
    generatedAt: new Date().toISOString(),
    email: fixture.email,
    userId: fixture.userId,
    kendraPresent: (stored?.facts || []).some((fact) => /Kendra/i.test(fact.text || '')),
    meiPresent: (stored?.facts || []).some((fact) => /Mei/i.test(fact.text || '')),
    deletedKeys: stored?.deletedKeys || [],
  }
  fs.mkdirSync(path.join(__dirname, 'evidence'), { recursive: true })
  fs.writeFileSync(path.join(__dirname, 'evidence', 'p33b-seed.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  if (!out.kendraPresent || !out.meiPresent) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

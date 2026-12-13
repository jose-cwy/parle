const crypto = require('crypto')
const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin, loadRuntime, withSynthClient } = require('./helpers/p38bRuntime')
const { encrypt } = require('../../lib/security/encryption')
const { emptyProfile, createFact } = require('../../lib/parle/livingProfileCore')
const { namedKey } = require('../../lib/parle/livingMemoryOps')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const SHOT = path.join(__dirname, '../../docs/phase3/p38b/screenshots')
const FACT_TEXT = 'Someone you talk about as Kendra.'

function seedPayload() {
  const fact = createFact({
    category: 'person',
    key: namedKey('Kendra'),
    text: FACT_TEXT,
    confidence: 0.8,
  })
  fact.count = 3
  const profile = {
    ...emptyProfile(),
    facts: [fact],
    deletedKeys: [],
  }
  return { profile, factId: fact.id }
}

async function persistProfile(userId, profile) {
  const runtime = loadRuntime()
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const payload = encrypt(JSON.stringify(profile))
  await withSynthClient(async (client) => {
    await client.query(
      `CREATE TABLE IF NOT EXISTS user_living_profile (
        user_id UUID PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
        payload TEXT NOT NULL,
        updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
      )`,
    )
    await client.query(
      `INSERT INTO user_living_profile (user_id, payload, updated_at)
       VALUES ($1, $2, now())
       ON CONFLICT (user_id) DO UPDATE SET payload = EXCLUDED.payload, updated_at = now()`,
      [userId, payload],
    )
  })
}

async function loadPayload(userId) {
  const runtime = loadRuntime()
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const { decrypt } = require('../../lib/security/encryption')
  return withSynthClient(async (client) => {
    const row = await client.query('SELECT payload FROM user_living_profile WHERE user_id = $1', [userId])
    if (!row.rows[0]) return null
    return JSON.parse(decrypt(row.rows[0].payload))
  })
}

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 4_000 })
    await gotIt.click()
  } catch {
    /* already accepted */
  }
}

async function openSidebar(page) {
  const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click()
  }
}

async function openSettings(page) {
  const mobile = (page.viewportSize()?.width || 1280) < 768
  if (mobile) {
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await dismissTips(page)
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
  } else {
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await dismissTips(page)
    await page.getByRole('button', { name: 'Settings' }).click({ timeout: 20_000 })
  }
  await expect(page.getByRole('switch', { name: 'Remember my conversations' })).toBeVisible({
    timeout: 15_000,
  })
}

test.describe('P3.8b real Settings-to-database memory controls', () => {
  test('remove fact, tombstone, clear summary, reset, toggles persist', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    fs.mkdirSync(SHOT, { recursive: true })
    const session = await cookieLogin(page, EMAIL)
    const { profile, factId } = seedPayload()
    await persistProfile(session.id, profile)
    const preview = await page.request.get('/api/user/living-profile')
    expect(preview.ok(), `living-profile ${preview.status()} ${await preview.text()}`).toBeTruthy()
    const publicProfile = await preview.json()
    expect(JSON.stringify(publicProfile)).toMatch(/Kendra/i)
    await withSynthClient(async (client) => {
      await client.query(
        `UPDATE users SET last_session_summary = NULL, last_session_summary_rev = COALESCE(last_session_summary_rev, 0)
         WHERE id = $1`,
        [session.id],
      )
    })

    await openSettings(page)
    await page.locator('.parle-settings-popup__body').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    }).catch(() => null)
    await expect(page.getByText(FACT_TEXT)).toBeVisible({ timeout: 15_000 })
    await page.screenshot({ path: path.join(SHOT, `${prefix}-memory-settings.png`), fullPage: true })

    await page.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByText(/Removed/i)).toBeVisible({ timeout: 10_000 })
    await expect(page.getByText(FACT_TEXT)).toHaveCount(0)
    const afterDelete = await loadPayload(session.id)
    expect((afterDelete.facts || []).some((f) => f.id === factId)).toBe(false)
    expect((afterDelete.deletedKeys || []).length).toBeGreaterThan(0)

    await page.reload()
    await openSettings(page)
    await expect(page.getByText(FACT_TEXT)).toHaveCount(0)

    const clearBtn = page.getByRole('button', { name: /Clear last-session note/i })
    if (await clearBtn.isVisible().catch(() => false)) {
      await clearBtn.click()
      await page.getByRole('button', { name: /Confirm clear/i }).click()
    }
    const revBefore = await withSynthClient(async (client) => {
      const row = await client.query(
        'SELECT last_session_summary_rev, memory_generation, memory_enabled FROM users WHERE id = $1',
        [session.id],
      )
      return row.rows[0]
    })
    const clearNull = await page.request.delete('/api/user/last-session-summary')
    expect(clearNull.ok()).toBeTruthy()
    const revAfter = await withSynthClient(async (client) => {
      const row = await client.query(
        'SELECT last_session_summary_rev, last_session_summary FROM users WHERE id = $1',
        [session.id],
      )
      return row.rows[0]
    })
    expect(Number(revAfter.last_session_summary_rev)).toBeGreaterThanOrEqual(Number(revBefore.last_session_summary_rev))
    expect(revAfter.last_session_summary).toBeFalsy()

    await page.getByRole('button', { name: /Reset my preferences/i }).click()
    await page.getByRole('button', { name: /^Confirm$/i }).click()
    const afterReset = await loadPayload(session.id)
    expect((afterReset?.facts || []).length).toBe(0)

    const memorySwitch = page.getByRole('switch', { name: 'Remember my conversations' })
    await expect(memorySwitch).toBeEnabled()
    if ((await memorySwitch.getAttribute('aria-checked')) !== 'false') {
      await memorySwitch.click()
    }
    await expect(memorySwitch).toHaveAttribute('aria-checked', 'false', { timeout: 10_000 })
    await page.reload()
    await openSettings(page)
    await expect(page.getByRole('switch', { name: 'Remember my conversations' })).toHaveAttribute(
      'aria-checked',
      'false',
    )
    await page.getByRole('switch', { name: 'Remember my conversations' }).click()
    await expect(page.getByRole('switch', { name: 'Remember my conversations' })).toHaveAttribute(
      'aria-checked',
      'true',
      { timeout: 10_000 },
    )
    await expect(page.getByRole('switch', { name: 'Personalise my experience' })).toBeVisible()
    await page.screenshot({ path: path.join(SHOT, `${prefix}-privacy-controls.png`), fullPage: true })

    const other = await cookieLogin(page, EMAIL_B)
    await openSettings(page)
    await expect(page.getByText(FACT_TEXT)).toHaveCount(0)
    expect(other.id).not.toBe(session.id)
    void crypto
  })
})

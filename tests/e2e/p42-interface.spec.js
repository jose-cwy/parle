const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin, withSynthClient, loadRuntime } = require('./helpers/p38bRuntime')
const { waitForChatReady, composer } = require('./helpers/chatReady')
const { encrypt } = require('../../lib/security/encryption')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P4.2 stays off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const VERIFY_ROOT = process.env.PARLE_VERIFICATION_ROOT
const SHOT = VERIFY_ROOT
  ? path.join(VERIFY_ROOT, 'p42/screenshots')
  : path.join(__dirname, '../../docs/phase4/p42/screenshots')
const EVIDENCE = VERIFY_ROOT
  ? path.join(VERIFY_ROOT, 'p42/evidence')
  : path.join(__dirname, '../../docs/phase4/p42/evidence')
const JOURNAL = 'Synthetic archive: I named the boundary and kept it.'

function prefix(testInfo) {
  return testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
}

function record(name, payload) {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  const file = path.join(EVIDENCE, `${name}.json`)
  let existing = []
  if (fs.existsSync(file)) existing = JSON.parse(fs.readFileSync(file, 'utf8'))
  existing.push({ at: new Date().toISOString(), ...payload })
  fs.writeFileSync(file, JSON.stringify(existing, null, 2))
}

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
}

test.describe('P4.2 interface consistency', () => {
  test('landing copy, four modes, CTA', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('link', { name: /start talking/i }).first()).toBeVisible({ timeout: 30_000 })
    const body = await page.locator('body').innerText()
    expect(body).not.toMatch(/heal from heartbreak/i)
    expect(body).not.toMatch(/six modes/i)
    expect(body).not.toMatch(/Guest Mode leaves no trace/i)
    expect(body).not.toMatch(/Start writing/i)
    expect(body).toMatch(/Cross/i)
    expect(body).toMatch(/Emotional/i)
    expect(body).toMatch(/Logical/i)
    expect(body).toMatch(/\bVent\b/i)
    expect(body).toMatch(/Chapters/i)
    await shot(page, `${p}-landing-after`)
    await page.getByRole('link', { name: /start talking/i }).first().click()
    await page.waitForURL(/\/chat/, { timeout: 20_000 })
    record('landing-cta', { project: p, url: page.url() })
  })

  test('greetings hide email local-part', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 })
    const heading = await page.getByRole('heading', { level: 1 }).innerText()
    expect(heading).not.toMatch(/testuser_guest_empty/i)
    await shot(page, `${p}-dashboard-greeting`)
    record('greeting', { project: p, heading })
  })

  test('navigation Chat label and Journal archive hop', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    await expect(page.getByRole('link', { name: /^Chat$/i }).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/AI Chatbot/i)).toHaveCount(0)
    await shot(page, `${p}-nav-chat`)
    if (p === 'mobile') {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: /Historical Journal/i }).click()
    } else {
      await page.getByRole('link', { name: /Journal archive/i }).first().click()
    }
    await page.waitForURL(/\/journal/, { timeout: 20_000 })
    await shot(page, `${p}-journal-archive`)
  })

  test('mobile onboarding does not intercept Save to Moments', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await page.route('**/api/chat/guest-send', async (route) => {
      const reply = 'A line worth keeping when the night goes quiet.'
      const body = `data: ${JSON.stringify({ delta: reply, done: true, reply })}\n\n`
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body })
    })
    await page.goto('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    await composer(page).fill('Hold this for me.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/night goes quiet/i).first()).toBeVisible({ timeout: 20_000 })
    const skip = page.getByRole('button', { name: /Skip onboarding|Skip for now/i })
    const skipVisible = await skip.isVisible().catch(() => false)
    await shot(page, `${p}-onboarding-moments`)
    const save = page.getByRole('button', { name: 'Save to Moments' }).first()
    await expect(save).toBeVisible({ timeout: 15_000 })
    await save.click()
    await expect(page.getByText(/Kept in Moments|Saved to Moments/i)).toBeVisible({ timeout: 10_000 })
    record('onboarding-moments', { project: p, skipVisible })
    if (skipVisible) await skip.click()
  })

  test('Settings dialog focus and visibility', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 })
    if (p === 'mobile') {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    } else {
      await page.getByRole('button', { name: 'Settings' }).first().click()
    }
    const dialog = page.getByRole('dialog').filter({ hasText: 'Settings' }).first()
    await expect(dialog).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Close settings' })).toBeVisible()
    await shot(page, `${p}-settings`)
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
  })

  test('Journal deletion confirmation is visible', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    const runtime = loadRuntime()
    process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
    const day = await withSynthClient(async (client) => {
      const d = (await client.query(`SELECT to_char(CURRENT_DATE - INTERVAL '4 days', 'YYYY-MM-DD') AS d`)).rows[0].d
      const user = (await client.query('SELECT id FROM users WHERE lower(email)=lower($1)', [EMAIL])).rows[0]
      await client.query(
        `INSERT INTO diary (user_id, content, entry_date, created_at)
         VALUES ($1, $2, $3::date, now() - INTERVAL '4 days')
         ON CONFLICT (user_id, entry_date) DO UPDATE SET content = EXCLUDED.content`,
        [user.id, encrypt(JOURNAL), d],
      )
      return d
    })
    await page.addInitScript(() => {
      try {
        localStorage.setItem('hsc.journal.privacy.v1', '1')
      } catch {
        /* ignore */
      }
    })
    await page.goto('/journal')
    const understand = page.getByRole('button', { name: /^I understand$/i })
    if (await understand.isVisible({ timeout: 5_000 }).catch(() => false)) await understand.click()
    await expect(page.locator('.haven-modal-layer')).toHaveCount(0)
    await page.getByRole('button', { name: `${day}, entry` }).click()
    await expect(page.getByText(/named the boundary/i).first()).toBeVisible({ timeout: 20_000 })
    const removePage = page.getByRole('button', { name: /Remove this page/i })
    const n = await removePage.count()
    for (let i = 0; i < n; i += 1) {
      if (await removePage.nth(i).isVisible()) {
        await removePage.nth(i).click()
        break
      }
    }
    await expect(page.getByText(/outside that deletion/i).last()).toBeVisible({ timeout: 10_000 })
    await expect(page.getByRole('button', { name: /^Keep$/i }).last()).toBeVisible()
    await shot(page, `${p}-journal-delete-confirm`)
    await page.getByRole('button', { name: /^Keep$/i }).last().click()
    await expect(page.getByRole('button', { name: `${day}, entry` })).toBeVisible()
  })

  test('Quotes attribution and Moments return to chat', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.goto('/quotes')
    await expect(page.getByText(/Quiet words/i).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/Be yourself; everyone else is already taken/i)).toHaveCount(0)
    await expect(page.getByText(/OSCAR WILDE/i).first()).toBeVisible()
    await expect(page.getByText(/Parlé originals|PARLÉ COLLECTION/i)).toHaveCount(0)
    await shot(page, `${p}-quotes`)
    await page.goto('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    if (await toggle.isVisible().catch(() => false)) await toggle.click()
    await page.getByRole('button', { name: 'Moments', exact: true }).click({ timeout: 15_000 })
    await expect(page.getByRole('link', { name: /Return to chat/i }).first()).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-moments-return`)
    await page.getByRole('link', { name: /Return to chat/i }).first().click()
    await waitForChatReady(page)
  })

  test('privacy control meets 24px target', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.goto('/chat')
    await waitForChatReady(page)
    const icon = page.getByRole('button', { name: 'Privacy and safety details' })
    const labeled = page.getByRole('button', { name: /Private space/i })
    const target = (await icon.first().isVisible().catch(() => false)) ? icon.first() : labeled.first()
    const box = await target.boundingBox()
    record('privacy-target', { project: p, box })
    expect(box).toBeTruthy()
    expect(box.width).toBeGreaterThanOrEqual(24)
    expect(box.height).toBeGreaterThanOrEqual(24)
    await shot(page, `${p}-privacy-target`)
  })
})

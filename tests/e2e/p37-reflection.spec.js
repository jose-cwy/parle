const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37/screenshots')
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const NOTE = 'Synthetic P3.7 note: I felt jealous last night and still kept the boundary I named.'

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
}

async function dismissPrivacy(page) {
  const understand = page.getByRole('button', { name: /I understand/i })
  try {
    await understand.waitFor({ state: 'visible', timeout: 6_000 })
    await understand.click()
  } catch {
    /* already dismissed */
  }
}

async function cookieLogin(page) {
  const login = await page.request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
  })
  if (!login.ok()) {
    throw new Error(`synthetic login failed ${login.status()} ${String(await login.text()).slice(0, 180)}`)
  }
}

test.describe('P3.7 reflection assessment', () => {
  test('guest Journal and Quotes require login', async ({ page }, testInfo) => {
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await page.goto('/journal')
    await expect(page).toHaveURL(/login/)
    await expect(page.getByRole('heading', { name: /log in/i })).toBeVisible({ timeout: 20_000 })
    if (prefix === 'desktop') await shot(page, 'desktop-guest-journal-login')
    if (prefix === 'mobile') await shot(page, 'mobile-guest-journal-login')

    await page.goto('/quotes')
    await expect(page).toHaveURL(/login/)
    if (prefix === 'desktop') await shot(page, 'desktop-guest-quotes-login')
  })

  test('authenticated Journal, Quotes, Moments, and Chat remain reachable', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)

    await page.goto('/journal')
    await dismissPrivacy(page)
    await expect(page.getByRole('navigation', { name: 'Calendar navigation' })).toBeVisible({ timeout: 20_000 })
    if (prefix === 'desktop') {
      await expect(page.getByRole('heading', { name: /A page for today/i })).toBeVisible()
      await expect(page.getByLabel("Today's journal entry")).toBeVisible()
      await shot(page, 'desktop-journal-empty')
    } else {
      await expect(page.getByText(/Tap a day to open your journal page/i)).toBeVisible()
    }

    const now = new Date()
    const todayKey = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
    await page.getByRole('button', { name: new RegExp(`^${todayKey}`) }).click()
    const editor = prefix === 'mobile'
      ? page.locator('.haven-journal__mobile-sheet')
      : page.locator('.haven-journal__desktop-editor')
    await expect(editor.getByRole('button', { name: /Save today/i })).toHaveCount(0)
    const retired = await page.request.post('/api/journal', {
      headers: { 'X-Client-Date': todayKey, 'Content-Type': 'application/json' },
      data: { content: NOTE },
    })
    expect(retired.status()).toBe(410)
    const listed = await page.request.get('/api/journal')
    expect(listed.ok()).toBeTruthy()
    if (prefix === 'desktop') await shot(page, 'desktop-journal-history')
    else await shot(page, 'mobile-journal-history')

    await page.goto('/quotes')
    await expect(page.getByRole('heading', { name: /Quiet words for loud feelings/i })).toBeVisible({ timeout: 20_000 })
    const openChapters = page.getByRole('button', { name: 'Open chapters' })
    if (await openChapters.isVisible().catch(() => false)) await openChapters.click()
    const reads = []
    page.on('request', (req) => {
      if (req.url().includes('/api/quotes/read')) reads.push(req.url())
    })
    await page.getByRole('button', { name: 'Healing' }).click()
    expect(reads.length, 'P3.7b: Quotes no longer POST /api/quotes/read').toBe(0)
    await expect(page.getByText(/healing isn't linear|Where there is sorrow/i).first()).toBeVisible()
    if (prefix === 'desktop') await shot(page, 'desktop-quotes')
    if (prefix === 'mobile') await shot(page, 'mobile-quotes')

    await page.goto('/dashboard')
    await expect(page).toHaveURL(/dashboard/)
    if (prefix === 'desktop') await shot(page, 'desktop-dashboard-nav')
    if (prefix === 'mobile') await shot(page, 'mobile-dashboard-nav')

    await page.goto('/moments')
    await expect(page.getByRole('heading', { name: 'Moments', exact: true })).toBeVisible({ timeout: 20_000 })
    await page.goto('/chat')
    await expect(page).toHaveURL(/\/chat/)
  })
})

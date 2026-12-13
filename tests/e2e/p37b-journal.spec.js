const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7b stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37b/screenshots')
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const NOTE = `Synthetic P3.7b: I named the boundary and kept it. ${Date.now()}`
const PRIVACY = /saved privately to your account and encrypted at rest/i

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

async function cookieLogin(page, email = EMAIL) {
  const login = await page.request.post('/api/auth/login', {
    data: { email, password: PASSWORD },
  })
  if (!login.ok()) {
    throw new Error(`synthetic login failed ${login.status()} ${String(await login.text()).slice(0, 180)}`)
  }
}

function todayKey() {
  const now = new Date()
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
}

function shiftKey(key, days) {
  const [y, m, d] = key.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + days))
  return `${dt.getUTCFullYear()}-${String(dt.getUTCMonth() + 1).padStart(2, '0')}-${String(dt.getUTCDate()).padStart(2, '0')}`
}

test.describe('P3.7b Journal reliability and Quotes tracking', () => {
  test('guest Journal still requires login', async ({ page }) => {
    await page.goto('/journal')
    await expect(page).toHaveURL(/login/)
  })

  test('date mismatch no longer blocks today; delete confirm; quotes untracked', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    const gone = await page.request.post('/api/quotes/read')
    expect(gone.status()).toBe(410)
    const today = todayKey()
    const past = shiftKey(today, -1)

    const hist = await page.request.post('/api/journal', {
      headers: { 'X-Client-Date': past, 'Content-Type': 'application/json' },
      data: { content: 'Synthetic historical page from another calendar day.' },
    })
    expect(hist.status(), `hist ${hist.status()}`).toBe(410)

    const todaySave = await page.request.post('/api/journal', {
      headers: { 'X-Client-Date': today, 'Content-Type': 'application/json' },
      data: { content: NOTE },
    })
    expect(todaySave.status(), `today ${todaySave.status()}`).toBe(410)

    await page.goto('/journal')
    await dismissPrivacy(page)
    await expect(page.getByText(PRIVACY).first()).toBeAttached({ timeout: 20_000 })
    await expect(page.getByText(/Pages you already wrote/i).first()).toBeAttached()
    await expect(page.getByRole('button', { name: /Save today/i })).toHaveCount(0)
    if (prefix === 'desktop') {
      await expect(page.getByText(PRIVACY).nth(0)).toBeVisible()
    } else {
      await expect(page.locator('.haven-journal__mobile-hint')).toContainText(/encrypted at rest/i)
    }
    if (prefix === 'desktop') await shot(page, 'desktop-journal-privacy')

    const rows = await (await page.request.get('/api/journal')).json()
    const todayRow = (rows || []).find((row) => String(row.entry_date).startsWith(today) || String(row.content).includes('P3.7b'))
    if (todayRow) {
      await page.getByRole('button', { name: new RegExp(`^${today}`) }).click()
      const todayPanel = prefix === 'mobile'
        ? page.locator('.haven-journal__mobile-sheet')
        : page.locator('.haven-locked-entry')
      await todayPanel.getByRole('button', { name: 'Remove this page' }).click()
      await expect(todayPanel.getByText(/Remove this page\?/i)).toBeVisible()
      await todayPanel.getByRole('button', { name: 'Keep' }).click()
    }

    const reads = []
    page.on('request', (req) => {
      if (req.url().includes('/api/quotes/read')) reads.push(req.url())
    })
    await page.goto('/quotes')
    await expect(page.getByRole('heading', { name: /Quiet words for loud feelings/i })).toBeVisible({ timeout: 20_000 })
    const openChapters = page.getByRole('button', { name: 'Open chapters' })
    if (await openChapters.isVisible().catch(() => false)) await openChapters.click()
    await page.getByRole('button', { name: 'Healing' }).click()
    await expect(page.getByText(/Where there is sorrow|healing isn't linear/i).first()).toBeVisible()
    expect(reads.length, 'no /api/quotes/read').toBe(0)
    if (prefix === 'desktop') await shot(page, 'desktop-quotes')
    if (prefix === 'mobile') await shot(page, 'mobile-quotes')
    await page.getByRole('button', { name: /Save this line/i }).first().click()

    await page.goto('/moments')
    await expect(page.getByRole('heading', { name: 'Moments', exact: true })).toBeVisible({ timeout: 20_000 })
    await page.goto('/dashboard')
    if (prefix === 'desktop') {
      await expect(page.getByText(/A line you kept close/i)).toBeVisible({ timeout: 20_000 })
    } else {
      await expect(page.locator('.haven-dashboard__quote-card')).toContainText(/sorrow|No line kept/i, { timeout: 20_000 })
    }
    await page.goto('/chat')
    await expect(page).toHaveURL(/\/chat/)
  })
})

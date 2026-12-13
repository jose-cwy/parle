const { test, expect, devices } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { composer, waitForChatReady } = require('./helpers/chatReady')

loadEnvLocal()

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const OVERLAY = /missing required error components/i

async function mockGuestSend(page) {
  await page.route('**/api/chat/guest-send', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ delta: 'I am here with you.', done: true, reply: 'I am here with you.' })}\n\n`,
    })
  })
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 40, limit: 40 }),
    }),
  )
}

function attachDiagnostics(page) {
  const consoles = []
  const exceptions = []
  const failed = []
  const statuses = []
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoles.push(msg.text().slice(0, 300))
  })
  page.on('pageerror', (error) => {
    exceptions.push(String(error && error.message ? error.message : error).slice(0, 300))
  })
  page.on('requestfailed', (req) => {
    failed.push({ url: req.url().split('?')[0], error: req.failure()?.errorText || 'failed' })
  })
  page.on('response', (res) => {
    const url = res.url()
    if (/\/chat|\/_next\/|\/api\/health|\/api\/chat\/v2-status/.test(url)) {
      statuses.push({ status: res.status(), url: url.split('?')[0] })
    }
  })
  return { consoles, exceptions, failed, statuses }
}

async function openSidebar(page) {
  const toggle = page
    .getByRole('button', { name: /open sidebar|open chat menu/i })
    .filter({ visible: true })
    .first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click()
    await page.locator('aside.parle-chat-sidebar--open').waitFor({ state: 'visible', timeout: 8_000 })
  }
}

test.describe('P1.6-B mobile chat mount', () => {
  test('Pixel 5 guest /chat mounts the V2 canvas without Next overlay', async ({ page }) => {
    test.setTimeout(90_000)
    const diag = attachDiagnostics(page)
    await mockGuestSend(page)
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    const body = await page.locator('body').innerText().catch(() => '')
    expect(body, `overlay=${body.slice(0, 180)} console=${diag.consoles.join('|')} exceptions=${diag.exceptions.join('|')} failed=${JSON.stringify(diag.failed)} http=${JSON.stringify(diag.statuses)}`).not.toMatch(OVERLAY)
    const field = await waitForChatReady(page)
    await expect(page.locator('.parle-chat-layout--canvas').first()).toBeVisible()
    await expect(field).toBeEnabled()
    await field.fill('p16b-mobile-ready')
    await expect(field).toHaveValue('p16b-mobile-ready')
  })

  test('Pixel 5 deleted conversation URL and New Chat stay usable', async ({ page }) => {
    test.setTimeout(90_000)
    await mockGuestSend(page)
    await page.goto(`${BASE}/chat?c=00000000-0000-4000-8000-ffffffffffff`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('body')).not.toContainText(OVERLAY)
    await expect(page.getByTestId('conversation-unavailable')).toBeVisible({ timeout: 45_000 })
    await page.getByRole('button', { name: /start a new chat/i }).click()
    const field = await waitForChatReady(page)
    await expect(field).toBeEnabled()
    await field.fill('p16b-keep')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 5_000 }).catch(() => {})
    await expect(page.getByText('p16b-keep').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-canvas-assistant').getByText('I am here with you.')).toBeVisible({ timeout: 20_000 })
    const history = page.locator('button.parle-chat-sidebar__session-btn')
    await openSidebar(page)
    const before = await history.count()
    await page.locator('button.parle-chat-sidebar__new-chat').click()
    await expect(page.getByText('p16b-keep')).toHaveCount(0)
    await expect.poll(async () => history.count()).toBe(before)
  })

  test('Pixel 5 live Luna, Chat/Focus, modes, sidebar, and reload persist', async ({ page }) => {
    test.setTimeout(120_000)
    await page.route('**/api/chat/guest-usage', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ remaining: 40, limit: 40 }),
      }),
    )
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await expect(page.locator('body')).not.toContainText(OVERLAY)
    const field = await waitForChatReady(page)
    await field.fill('I feel heavy tonight. p16b-live-luna')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 5_000 }).catch(() => {})
    await expect(page.getByText('p16b-live-luna').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 70_000 })
    const assistant = page.locator('.parle-canvas-assistant').filter({ hasNot: page.locator('.parle-canvas-thinking') })
    await expect(assistant.first()).toBeVisible({ timeout: 20_000 })
    const assistantText = String(await assistant.first().innerText()).trim()
    expect(assistantText.length).toBeGreaterThan(8)
    expect(assistantText).not.toMatch(/couldn't respond just now/i)
    await expect(page.getByRole('button', { name: 'Chat', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.locator('.parle-canvas-focus').first()).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await openSidebar(page)
    await expect(page.locator('aside.parle-chat-sidebar--open, aside.parle-chat-sidebar').first()).toBeVisible()
    const close = page.getByRole('button', { name: /close sidebar|close chat menu/i }).filter({ visible: true }).first()
    if (await close.isVisible().catch(() => false)) await close.click()
    await page.reload()
    await expect(page.locator('body')).not.toContainText(OVERLAY)
    await expect(page.getByText('p16b-live-luna').first()).toBeVisible({ timeout: 20_000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
    expect(overflow).toBe(false)
  })
})

test.describe('P1.6-B iPhone SE viewport', () => {
  test.use({
    viewport: devices['iPhone SE'].viewport,
    isMobile: true,
    hasTouch: true,
  })

  test('narrow viewport hydrates a usable composer', async ({ page }) => {
    test.setTimeout(90_000)
    const diag = attachDiagnostics(page)
    await mockGuestSend(page)
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    const body = await page.locator('body').innerText().catch(() => '')
    expect(body, `overlay=${body.slice(0, 180)} exceptions=${diag.exceptions.join('|')}`).not.toMatch(OVERLAY)
    const field = await waitForChatReady(page)
    await expect(field).toBeEnabled()
    await openSidebar(page)
    await expect(page.locator('aside.parle-chat-sidebar')).toBeVisible()
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
    expect(overflow).toBe(false)
  })
})

const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { signToken } = require('../../lib/auth')
const { composer, openReadyChat, waitForChatReady } = require('./helpers/chatReady')

loadEnvLocal()

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const EMAIL = process.env.TEST_PARLE_EMAIL || 'testuser_a@parle.test'
const USER_IDS = {
  [EMAIL]: process.env.TEST_PARLE_USER_A || 'a931cdfd-7d58-48b7-ab78-3a61a73815c1',
}

test.describe('P1.4-B chat readiness', () => {
  test('guest /chat hydrates a usable V2 composer without a navigation loop', async ({ page }) => {
    test.setTimeout(45_000)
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
    const { field, navigations, consoles, failed, url } = await openReadyChat(page, BASE)
    const uniqueUrls = [...new Set(navigations.map((row) => row.url.split('#')[0]))]
    expect(uniqueUrls.length, `navigations=${JSON.stringify(navigations)} console=${consoles.join('|')} failed=${JSON.stringify(failed)}`).toBeLessThanOrEqual(3)
    expect(url).toMatch(/\/chat/)
    await expect(page.locator('.parle-chat-layout--canvas, .parle-canvas-header').first()).toBeVisible()
    await expect(page.locator('.parle-chat-msg__bubble--user')).toHaveCount(0)
    await expect(field).toBeEnabled()
    await field.fill('p14b-ready-guest')
    await expect(field).toHaveValue('p14b-ready-guest')

    const posted = page.waitForRequest((req) =>
      req.method() === 'POST' && req.url().includes('/api/chat/guest-send'),
    )
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await posted
    const skip = page.getByRole('button', { name: /skip onboarding/i })
    await skip.click({ timeout: 5_000 }).catch(() => {})
    await expect(page.getByText('p14b-ready-guest').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.parle-canvas-assistant').getByText('I am here with you.')).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0)
    await expect(field).toBeEnabled()
  })

  test('authenticated /chat hydrates a usable V2 composer', async ({ page }) => {
    test.setTimeout(45_000)
    const token = signToken({ id: USER_IDS[EMAIL], email: EMAIL })
    await page.context().addCookies([{ name: 'hs_session', value: token, url: BASE }])
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    const field = await waitForChatReady(page)
    await expect(page.locator('.parle-chat-layout--canvas, .parle-canvas-header').first()).toBeVisible()
    await expect(field).toBeEnabled()
    await field.fill('p14b-ready-auth')
    await expect(field).toHaveValue('p14b-ready-auth')
  })
})

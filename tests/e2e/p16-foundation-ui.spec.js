const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { composer, openReadyChat, waitForChatReady } = require('./helpers/chatReady')

loadEnvLocal()

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const MISSING_ID = '00000000-0000-4000-8000-ffffffffffff'

async function mockGuestNetwork(page) {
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

async function openSidebar(page) {
  const aside = page.locator('aside.parle-chat-sidebar')
  const alreadyOpen = await aside.evaluate((el) =>
    el.classList.contains('parle-chat-sidebar--open'),
  ).catch(() => false)
  if (alreadyOpen) return
  const toggle = page
    .getByRole('button', { name: /open sidebar|open chat menu/i })
    .filter({ visible: true })
    .first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click()
    await page.locator('aside.parle-chat-sidebar--open').waitFor({ state: 'visible', timeout: 8_000 })
  }
}

async function skipOnboarding(page) {
  const skip = page.getByRole('button', { name: /skip onboarding/i })
  await skip.click({ timeout: 5_000 }).catch(() => {})
}

test.describe('P1.6 foundation UI gates', () => {
  test('deleted conversation URL shows an unavailable state instead of a blank new chat', async ({ page }) => {
    test.setTimeout(70_000)
    await mockGuestNetwork(page)
    await page.goto(`${BASE}/chat?c=${MISSING_ID}`, { waitUntil: 'domcontentloaded' })
    await expect(page.getByTestId('conversation-unavailable')).toBeVisible({ timeout: 45_000 })
    await expect(page.getByRole('button', { name: /start a new chat/i })).toBeVisible()
    await expect(page).toHaveURL(new RegExp(`[?&]c=${MISSING_ID}`))
    await page.getByRole('button', { name: /start a new chat/i }).click()
    const field = await waitForChatReady(page)
    await expect(page.getByTestId('conversation-unavailable')).toHaveCount(0)
    await expect(field).toBeEnabled()
    expect(new URL(page.url()).searchParams.get('c')).toBeFalsy()
  })

  test('New Chat does not add an empty history row', async ({ page }) => {
    test.setTimeout(90_000)
    await mockGuestNetwork(page)
    const { field } = await openReadyChat(page, BASE)
    await field.fill('p16-keep-this-thread')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await skipOnboarding(page)
    await expect(page.getByText('p16-keep-this-thread').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.parle-canvas-assistant').getByText('I am here with you.')).toBeVisible({ timeout: 15_000 })

    const history = page.locator('button.parle-chat-sidebar__session-btn')
    const before = await history.count()
    expect(before).toBeGreaterThan(0)
    await openSidebar(page)
    await page.locator('button.parle-chat-sidebar__new-chat').click()
    await expect(composer(page)).toBeEnabled({ timeout: 15_000 })
    await expect(page.getByText('p16-keep-this-thread')).toHaveCount(0)
    await expect.poll(async () => history.count()).toBe(before)
    await expect(page.getByTestId('conversation-unavailable')).toHaveCount(0)
  })
})

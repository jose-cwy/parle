const { test, expect } = require('@playwright/test')
const { waitForChatReady } = require('./helpers/chatReady')

test.describe('Landing page', () => {
  test('navbar wordmark and hero CTA route to chat', async ({ page }) => {
    await page.goto('/')
    await expect(page.getByRole('link', { name: /parlé/i }).first()).toBeVisible()
    const startTalking = page.getByRole('link', { name: /just start talking|start talking/i }).first()
    await expect(startTalking).toBeVisible()
    await startTalking.click()
    await expect(page).toHaveURL(/\/chat/)
  })

  test('marketing nav drawer opens and closes', async ({ page }, testInfo) => {
    if (testInfo.project.name === 'mobile') {
      test.skip(true, 'Landing hamburger is desktop-nav specific in this viewport/channel.')
    }
    await page.goto('/')
    const menuButton = page.getByRole('button', { name: /open menu|menu/i }).first()
    await menuButton.click()
    await expect(page.getByRole('dialog', { name: /navigation menu/i })).toBeVisible()
    await expect(page.getByRole('link', { name: /start talking|talk it through/i }).first()).toBeVisible()
    await page.keyboard.press('Escape')
    await expect(page.getByRole('dialog', { name: /navigation menu/i })).toBeHidden()
  })

  test('footer links route to terms and contact', async ({ page }) => {
    await page.goto('/')
    await page.getByRole('link', { name: /terms & safety|terms/i }).first().click()
    await expect(page).toHaveURL(/\/terms/)
    await page.goto('/')
    await page.getByRole('link', { name: /contact/i }).first().click()
    await expect(page).toHaveURL(/\/contact/)
  })
})

test.describe('Auth redirects', () => {
  test('guest journal access redirects to login', async ({ page }) => {
    await page.goto('/journal')
    await expect(page).toHaveURL(/\/login/)
  })

  test('guest quotes access redirects to login', async ({ page }) => {
    await page.goto('/quotes')
    await expect(page).toHaveURL(/\/login/)
  })
})

test.describe('Guest chat crisis detection', () => {
  test('crisis message returns Singapore hotlines', async ({ page }) => {
    await page.goto('/chat')
    const input = await waitForChatReady(page, { timeout: 45_000 })
    await expect(input).toBeVisible()
    await expect(input).toHaveAttribute('placeholder', /or write what's on your mind/i)
    await input.fill("i don't want to be here anymore")
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    await expect(page.getByText(/1767/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByText(/1771/)).toBeVisible()
    await expect(page.getByText(/995/)).toBeVisible()
    await expect(page.getByRole('dialog', { name: /quick question so i can show up better/i })).toHaveCount(0)
    await expect(page.getByRole('button', { name: /skip onboarding/i })).toHaveCount(0)
    const privacyIcon = page.getByRole('button', { name: 'Privacy and safety details' })
    const privacyLabel = page.getByRole('button', { name: /Private space/i })
    const privacy = (await privacyIcon.first().isVisible().catch(() => false))
      ? privacyIcon.first()
      : privacyLabel.first()
    await expect(privacy).toBeVisible()
    await privacy.click()
    await expect(page.getByRole('dialog').filter({ hasText: /SOS|emergency|crisis|safety|1771/i }).first()).toBeVisible({
      timeout: 10_000,
    })
    await expect(input).toBeEnabled()
  })
})

test.describe('Public access control', () => {
  test('unauthenticated admin overview is not found', async ({ page }) => {
    const res = await page.goto('/admin')
    expect(res?.status()).toBe(404)
  })

  test('login page is reachable for guests', async ({ page }) => {
    await page.goto('/login')
    await expect(page).toHaveURL(/\/login/)
    await expect(page.getByRole('button', { name: /^log in$/i })).toBeVisible()
  })
})

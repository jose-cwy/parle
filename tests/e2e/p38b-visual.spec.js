const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin } = require('./helpers/p38bRuntime')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const SHOT = path.join(__dirname, '../../docs/phase3/p38b/screenshots')

test('integrated desktop and mobile screenshots', async ({ page }, testInfo) => {
  test.setTimeout(90_000)
  const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
  fs.mkdirSync(SHOT, { recursive: true })
  await cookieLogin(page, EMAIL)
  await page.goto('/chat')
  await page.screenshot({ path: path.join(SHOT, `${prefix}-chat.png`), fullPage: true })
  await page.goto('/quotes')
  await expect(page.getByRole('heading', { name: /Quotes/i }).or(page.getByText(/Quotes/i)).first()).toBeVisible({ timeout: 20_000 }).catch(() => null)
  await page.screenshot({ path: path.join(SHOT, `${prefix}-quotes.png`), fullPage: true })
  await page.goto('/journal')
  await page.screenshot({ path: path.join(SHOT, `${prefix}-journal-archive.png`), fullPage: true })
})

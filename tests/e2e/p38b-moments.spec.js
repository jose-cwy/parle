const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin, withSynthClient } = require('./helpers/p38bRuntime')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const SHOT = path.join(__dirname, '../../docs/phase3/p38b/screenshots')
const TEXT = 'Synthetic P3.8b moment: keep the boundary even when missing them feels loud.'

test.describe('P3.8b authenticated Moments persistence', () => {
  test('create, persist, isolate, delete', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    fs.mkdirSync(SHOT, { recursive: true })
    await cookieLogin(page, EMAIL)

    const created = await page.request.post('/api/moments', {
      data: { text: TEXT, source: 'response' },
    })
    expect(created.ok(), `create ${created.status()} ${await created.text()}`).toBeTruthy()
    const body = await created.json()
    const momentId = body.moment?.id || body.id

    await page.goto('/moments')
    await expect(page.getByText(/Synthetic P3.8b moment/i)).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: path.join(SHOT, `${prefix}-moments.png`), fullPage: true })
    await page.reload()
    await expect(page.getByText(/Synthetic P3.8b moment/i)).toBeVisible()
    await page.context().clearCookies()
    await cookieLogin(page, EMAIL)
    await page.goto('/moments')
    await expect(page.getByText(/Synthetic P3.8b moment/i)).toBeVisible()

    const dup = await page.request.post('/api/moments', {
      data: { text: TEXT, source: 'response' },
    })
    expect([200, 201, 409].includes(dup.status()), `dup ${dup.status()}`).toBeTruthy()

    await cookieLogin(page, EMAIL_B)
    await page.goto('/moments')
    await expect(page.getByText(/Synthetic P3.8b moment/i)).toHaveCount(0)

    await cookieLogin(page, EMAIL)
    await page.goto('/moments')
    const remove = page.getByRole('button', { name: /Remove|Delete/i }).first()
    if (await remove.isVisible().catch(() => false)) {
      await remove.click()
    } else if (momentId) {
      const del = await page.request.delete(`/api/moments/${momentId}`)
      expect(del.ok()).toBeTruthy()
      await page.reload()
    }
    await expect(page.getByText(/Synthetic P3.8b moment/i)).toHaveCount(0)
  })
})

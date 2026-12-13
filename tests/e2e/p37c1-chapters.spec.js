const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.1 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37c1/screenshots')
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
}

async function cookieLogin(page) {
  const login = await page.request.post('/api/auth/login', {
    data: { email: EMAIL, password: PASSWORD },
  })
  if (!login.ok()) {
    throw new Error(`synthetic login failed ${login.status()} ${String(await login.text()).slice(0, 180)}`)
  }
}

async function installSyntheticMedia(page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const tracks = []
      if (constraints && constraints.video) {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 320
        canvas.captureStream(8).getVideoTracks().forEach((track) => tracks.push(track))
      }
      const audioCtx = new AudioContext()
      const dest = audioCtx.createMediaStreamDestination()
      dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
      return new MediaStream(tracks)
    }
  })
}

test.describe('P3.7c.1 Chapters foundation', () => {
  test('guest Chapters requires login', async ({ page }) => {
    await page.goto('/chapters')
    await expect(page).toHaveURL(/login/, { timeout: 20_000 })
  })

  test('standalone Chapters layouts, modes, and presentation states', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    await installSyntheticMedia(page)

    await page.goto('/dashboard')
    await expect(page.locator('a[href="/chapters"]').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('a[href="/journal"]')).toHaveCount(0)

    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-chat-layout')).toHaveCount(0)
    await expect(page.getByText(/first chapter starts whenever/i)).toBeVisible()
    await expect(page.getByRole('radio', { name: 'Video' })).toHaveAttribute('aria-checked', 'true')
    await shot(page, `${prefix}-empty-video`)

    await page.getByRole('radio', { name: 'Audio only' }).click()
    await expect(page.getByRole('radio', { name: 'Audio only' })).toHaveAttribute('aria-checked', 'true')
    await shot(page, `${prefix}-empty-audio`)

    await page.getByRole('radio', { name: 'Video' }).click()
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByText(/Nothing is being recorded yet/i)).toBeVisible({ timeout: 20_000 })
    await page.locator('.parle-chapters__well').scrollIntoViewIfNeeded()
    await shot(page, `${prefix}-recording-presentation`)
    await page.getByRole('button', { name: 'Close' }).click()

    await page.goto('/chapters?preview=1')
    await expect(page.getByText(/Design preview/i)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/Synthetic preview/i).first()).toBeVisible()
    await expect(page.getByText(/After the call/i)).toBeVisible()
    await page.getByRole('radio', { name: 'Video' }).click()
    await shot(page, `${prefix}-populated`)
    await shot(page, `${prefix}-landscape`)
    await page.getByRole('radio', { name: 'Audio only' }).click()
    await shot(page, `${prefix}-populated-audio`)
    await page.getByRole('radio', { name: 'Video' }).click()

    await page.getByRole('button', { name: /Quiet morning/i }).click()
    await expect(page.getByText(/Development fixture/i)).toBeVisible()
    await expect(page.getByText(/not a saved recording/i)).toBeVisible()
    await page.locator('.parle-chapters__well').scrollIntoViewIfNeeded()
    await shot(page, `${prefix}-playback-presentation`)

    await page.locator('.parle-chapters__back').click()
    await expect(page).toHaveURL(/dashboard/)

    await page.goto('/chat')
    await expect(page.locator('.parle-chat-layout')).toBeVisible({ timeout: 20_000 })
    await page.goto('/moments')
    await expect(page.getByRole('heading', { name: /Moments/i }).first()).toBeVisible({ timeout: 20_000 })
  })
})

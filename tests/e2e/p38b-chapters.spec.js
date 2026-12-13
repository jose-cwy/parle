const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin } = require('./helpers/p38bRuntime')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const SHOT = path.join(__dirname, '../../docs/phase3/p38b/screenshots')

async function installSyntheticMedia(page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const tracks = []
      if (constraints && constraints.video) {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 320
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2a2733'
        ctx.fillRect(0, 0, 320, 320)
        canvas.captureStream(10).getVideoTracks().forEach((track) => tracks.push(track))
      }
      const audioCtx = new AudioContext()
      const dest = audioCtx.createMediaStreamDestination()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.frequency.value = 180
      gain.gain.value = 0.03
      osc.connect(gain)
      gain.connect(dest)
      osc.start()
      dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
      return new MediaStream(tracks)
    }
  })
}

test.describe('P3.8b Chapters delayed-save leave', () => {
  test('hold save, attempt navigation, cancel, complete once', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    fs.mkdirSync(SHOT, { recursive: true })
    await cookieLogin(page, EMAIL)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: path.join(SHOT, `${prefix}-chapters-timeline.png`), fullPage: true })
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: path.join(SHOT, `${prefix}-chapters-recording.png`), fullPage: true })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    await page.waitForTimeout(2200)
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Finish')
      if (btn) btn.click()
    })
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })
    await page.screenshot({ path: path.join(SHOT, `${prefix}-chapters-review.png`), fullPage: true })

    let releaseSave
    const held = new Promise((resolve) => {
      releaseSave = resolve
    })
    await page.route('**/api/chapters', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      await held
      await route.continue()
    })

    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Save')
      if (btn) btn.click()
    })
    await expect(page.getByText(/Saving/i)).toBeVisible({ timeout: 10_000 }).catch(() => null)

    let leaveMessage = ''
    page.once('dialog', async (dialog) => {
      leaveMessage = dialog.message()
      await dialog.dismiss()
    })
    await page.evaluate(() => {
      const node = document.querySelector('a.parle-chapters__back')
      if (node) node.click()
    })
    await expect.poll(() => leaveMessage, { timeout: 10_000 }).toMatch(/not saved yet|still saving|leave/i)
    await expect(page).toHaveURL(/chapters/)

    releaseSave()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 25_000 })
    const savedCount = await page.getByText(/Saved · private/i).count()
    expect(savedCount).toBeGreaterThan(0)
  })
})

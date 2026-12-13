const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { signToken } = require('../../lib/auth')
const { assertIsolatedDatabaseUrl } = require('../../lib/parle/assertIsolatedDatabase')

loadEnvLocal()

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.8 stays off production')

const EMAIL_EMPTY = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const RUNTIME_PATH = path.join(os.tmpdir(), 'parle-synth-runtime.json')
const SHOT_DIR = path.join(__dirname, '../../docs/phase3/p38/screenshots')

function loadRuntime() {
  if (fs.existsSync(RUNTIME_PATH)) {
    const runtime = JSON.parse(fs.readFileSync(RUNTIME_PATH, 'utf8'))
    assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'e2e' })
    return runtime
  }
  const url = 'postgresql://parle@127.0.0.1:33868/parle_synth'
  assertIsolatedDatabaseUrl(url, { purpose: 'e2e' })
  return { databaseUrl: url }
}

async function cookieLogin(page, email) {
  const runtime = loadRuntime()
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const row = (await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [email])).rows[0]
  await client.end()
  if (!row) throw new Error(`no user ${email}`)
  const token = signToken({ id: row.id, email: row.email })
  const origin = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3188'
  await page.context().addCookies([{ name: 'hs_session', value: token, url: origin }])
}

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

async function captureAndReview(page) {
  await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText(/Recording ·/i)).toBeVisible()
  await page.waitForTimeout(2200)
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })
}

test.describe('P3.8 remaining Chapters recording-loss', () => {
  test('leave during save, 401 during save, navigate during recording', async ({ page }) => {
    test.setTimeout(120_000)
    await cookieLogin(page, EMAIL_EMPTY)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    let leaveMessage = ''
    page.once('dialog', async (dialog) => {
      leaveMessage = dialog.message()
      await dialog.dismiss()
    })
    await page.evaluate(() => {
      const node = document.querySelector('a.parle-chapters__back')
      if (node) node.click()
    })
    await expect.poll(() => leaveMessage).toMatch(/not saved yet/i)
    await expect(page).toHaveURL(/chapters/)
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    const hideErrors = page.getByRole('button', { name: 'Hide Errors' })
    if (await hideErrors.isVisible().catch(() => false)) await hideErrors.click()
    await page.keyboard.press('Escape')
    await page.waitForTimeout(2200)
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Finish')
      if (btn) btn.click()
    })
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })

    let mode = 'unauth'
    await page.route('**/api/chapters', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      if (mode === 'unauth') {
        await route.fulfill({
          status: 401,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Unauthorized' }),
        })
        return
      }
      await route.continue()
    })
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Save')
      if (btn) btn.click()
    })
    await expect(page.getByText(/session ended|still on this device/i)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/Saved · private/i)).toHaveCount(0)
    mode = 'ok'
    if (await hideErrors.isVisible().catch(() => false)) await hideErrors.click()
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => /Try saving again/i.test(node.textContent || ''))
      if (btn) btn.click()
    })
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
  })

  test('desktop integrated screenshots', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    test.skip(testInfo.project.name !== 'chromium', 'desktop shots once')
    fs.mkdirSync(SHOT_DIR, { recursive: true })
    await cookieLogin(page, EMAIL_EMPTY)
    await installSyntheticMedia(page)
    await page.goto('/chat')
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-chat.png'), fullPage: true })
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-chapters-idle.png'), fullPage: true })
    await captureAndReview(page)
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-chapters-review.png'), fullPage: true })
    const settings = page.getByTitle('Settings')
    if (await settings.isVisible().catch(() => false)) {
      await settings.click()
      await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-settings.png'), fullPage: true })
    }
    await page.goto('/moments')
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-moments.png'), fullPage: true })
    await page.goto('/quotes')
    await page.screenshot({ path: path.join(SHOT_DIR, 'desktop-quotes.png'), fullPage: true })
  })
})

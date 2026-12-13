const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.2 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37c2/screenshots')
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
      const wantVideo = Boolean(constraints && constraints.video)
      const tracks = []
      if (wantVideo) {
        const canvas = document.createElement('canvas')
        canvas.width = 480
        canvas.height = 480
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2a2733'
        ctx.fillRect(0, 0, 480, 480)
        ctx.fillStyle = '#c5b7e3'
        ctx.beginPath()
        ctx.arc(240, 196, 72, 0, Math.PI * 2)
        ctx.fill()
        canvas.captureStream(12).getVideoTracks().forEach((track) => tracks.push(track))
      }
      const audioCtx = new AudioContext()
      const dest = audioCtx.createMediaStreamDestination()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.frequency.value = 196
      gain.gain.value = 0.03
      osc.connect(gain)
      gain.connect(dest)
      osc.start()
      dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
      return new MediaStream(tracks)
    }
  })
}

async function openPreview(page) {
  await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
}

test.describe('P3.7c.2 Chapters recording', () => {
  test('video and audio recording, pause, review, retake, discard', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-idle`)

    await openPreview(page)
    await expect(page.getByText(/Camera ready · not recording/i)).toBeVisible()
    await expect(page.locator('.parle-chapters__live-video')).toBeVisible()
    await page.locator('.parle-chapters__well').scrollIntoViewIfNeeded()
    await shot(page, `${prefix}-camera-preview`)

    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/^Recording ·/)).toBeVisible()
    await page.waitForTimeout(1200)
    await shot(page, `${prefix}-video-recording`)

    const pause = page.getByRole('button', { name: 'Pause' })
    if (await pause.isVisible().catch(() => false)) {
      await pause.click()
      await expect(page.getByText(/^Paused ·/)).toBeVisible()
      await shot(page, `${prefix}-paused`)
      await page.getByRole('button', { name: 'Resume' }).click()
      await expect(page.getByText(/^Recording ·/)).toBeVisible()
    }

    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/only on this device until you choose Save/i)).toBeVisible()
    await expect(page.locator('.parle-chapters__review-video')).toBeVisible()
    const bytes = Number(await page.locator('.parle-chapters').getAttribute('data-bytes'))
    expect(bytes).toBeGreaterThan(0)
    await page.locator('.parle-chapters__well').scrollIntoViewIfNeeded()
    await shot(page, `${prefix}-video-review`)

    await page.getByRole('button', { name: 'Record again' }).click()
    await expect(page.getByText(/Record again\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Record again' }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 20_000 })

    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByText(/Discard this recording\?/i)).toBeVisible()
    await shot(page, `${prefix}-discard-confirm`)
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible()
    await page.getByRole('button', { name: 'Discard' }).click()
    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByRole('button', { name: /Tap to record|Open camera/i })).toBeVisible()

    await page.getByRole('radio', { name: 'Audio only' }).click()
    await openPreview(page)
    await expect(page.getByText(/Microphone ready · not recording/i)).toBeVisible()
    await expect(page.locator('.parle-chapters__live-video')).toHaveCount(0)
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/^Recording ·/)).toBeVisible()
    await shot(page, `${prefix}-audio-recording`)
    await page.waitForTimeout(800)
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.locator('audio.parle-chapters__player')).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-audio-review`)
  })

  test('five-minute cap stops recording in development override', async ({ page }) => {
    await cookieLogin(page)
    await installSyntheticMedia(page)
    await page.goto('/chapters?maxSeconds=2')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await openPreview(page)
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 15_000 })
    const bytes = Number(await page.locator('.parle-chapters').getAttribute('data-bytes'))
    const mime = await page.locator('.parle-chapters__meta').innerText()
    fs.mkdirSync(SHOT, { recursive: true })
    fs.writeFileSync(
      path.join(SHOT, 'synthetic-size-sample.json'),
      JSON.stringify({ bytes, mime, maxSeconds: 2, source: 'canvas.captureStream + oscillator' }, null, 2),
    )
  })

  test('permission denial is explained and does not start capture', async ({ page }, testInfo) => {
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = () =>
        Promise.reject(Object.assign(new Error('denied'), { name: 'NotAllowedError' }))
    })
    await cookieLogin(page)
    await page.goto('/chapters')
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByText(/access was not granted/i)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/^Recording ·/)).toHaveCount(0)
    await shot(page, `${prefix}-permission-denied`)
  })

  test('no upload requests during a recording session', async ({ page }) => {
    const uploads = []
    page.on('request', (req) => {
      const url = req.url()
      if (/\/api\/chapters|upload|r2|s3/i.test(url) && req.method() !== 'GET') uploads.push(`${req.method()} ${url}`)
    })
    await cookieLogin(page)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await openPreview(page)
    await page.getByRole('button', { name: 'Start recording' }).click()
    await page.waitForTimeout(600)
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 20_000 })
    expect(uploads, uploads.join(',')).toEqual([])
  })
})

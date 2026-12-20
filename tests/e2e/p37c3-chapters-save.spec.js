const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.3 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37c3/screenshots')
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
}

async function cookieLogin(page, email = EMAIL) {
  const login = await page.request.post('/api/auth/login', {
    data: { email, password: PASSWORD },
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
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2a2733'
        ctx.fillRect(0, 0, 320, 320)
        ctx.fillStyle = '#c5b7e3'
        ctx.beginPath()
        ctx.arc(160, 130, 48, 0, Math.PI * 2)
        ctx.fill()
        canvas.captureStream(10).getVideoTracks().forEach((track) => tracks.push(track))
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

async function captureAndReview(page) {
  for (let attempt = 0; attempt < 3; attempt += 1) {
    if (await page.getByRole('button', { name: /Open camera or microphone preview/i }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    }
    if (await page.getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Try again' }).click()
    }
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/ready · not recording/i)).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1400)
    await page.getByRole('button', { name: 'Finish' }).click()
    const review = page.getByText(/Review · not saved/i)
    try {
      await expect(review).toBeVisible({ timeout: 8_000 })
      return
    } catch {
      /* retry empty capture */
    }
  }
  await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 5_000 })
}

test.describe('P3.7c.3 Chapters private save', () => {
  test('save, persist, play, isolate, and delete', async ({ page, browser }, testInfo) => {
    test.setTimeout(150_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    const prior = await page.request.get('/api/chapters')
    if (prior.ok()) {
      const rows = await prior.json()
      for (const row of Array.isArray(rows) ? rows : []) {
        await page.request.delete(`/api/chapters/${row.id}`)
      }
    }
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })

    const anon = await browser.newContext()
    const unauthorized = await anon.request.post('/api/chapters', {
      headers: { origin: page.url() },
      data: 'nope',
    }).catch(() => ({ status: () => 401 }))
    expect([401, 403].includes(unauthorized.status())).toBeTruthy()
    await anon.close()

    await page.getByRole('radio', { name: 'Video' }).click()
    await captureAndReview(page)
    await page.getByPlaceholder('A few words, if you want').fill('Quiet evening')
    await page.locator('.parle-chapters__well').scrollIntoViewIfNeeded()
    await shot(page, `${prefix}-review-before-save`)

    await page.route('**/api/chapters', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      if (!page._parleFailOnce) {
        page._parleFailOnce = true
        await route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'Could not save this chapter. It is still on this device if you want to try again.' }),
        })
        return
      }
      await route.continue()
    })

    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/still on this device/i)).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-save-failed`)
    await expect(page.getByRole('button', { name: 'Try saving again' })).toBeVisible()

    const saveWait = page.waitForResponse((res) => res.url().includes('/api/chapters') && res.request().method() === 'POST' && res.status() === 201)
    await page.getByRole('button', { name: 'Try saving again' }).click()
    await expect(page.getByText(/Saving privately/i)).toBeVisible()
    await shot(page, `${prefix}-saving`)
    await saveWait
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-chapters__headline', { hasText: 'Quiet evening' })).toBeVisible()
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toHaveCount(1)
    await shot(page, `${prefix}-saved-playback`)
    await shot(page, `${prefix}-saved-collection`)

    const listed = await (await page.request.get('/api/chapters')).json()
    expect(listed.some((row) => row.title === 'Quiet evening')).toBeTruthy()
    const saved = listed.find((row) => row.title === 'Quiet evening')
    expect(saved.durationMs).toBeGreaterThan(200)
    expect(saved.byteSize).toBeGreaterThan(0)
    expect(saved.mode).toBe('video')
    fs.writeFileSync(
      path.join(SHOT, 'synthetic-saved-sizes.json'),
      JSON.stringify({ video: saved, note: 'synthetic canvas/oscillator, not a laptop camera' }, null, 2),
    )

    await page.reload()
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toBeVisible({ timeout: 20_000 })

    await page.request.post('/api/auth/logout')
    await cookieLogin(page)
    await page.goto('/chapters')
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toBeVisible({ timeout: 20_000 })

    const other = await browser.newContext()
    const pageB = await other.newPage()
    await cookieLogin(pageB, EMAIL_B)
    const stolenList = await (await pageB.request.get('/api/chapters')).json()
    expect(Array.isArray(stolenList) && stolenList.some((row) => row.id === saved.id)).toBeFalsy()
    const stolenGet = await pageB.request.get(`/api/chapters/${saved.id}`)
    expect(stolenGet.status()).toBe(404)
    const stolenMedia = await pageB.request.get(`/api/chapters/${saved.id}/media`)
    expect(stolenMedia.status()).toBe(404)
    const stolenDelete = await pageB.request.delete(`/api/chapters/${saved.id}`)
    expect(stolenDelete.status()).toBe(404)
    await other.close()

    await page.getByRole('radio', { name: 'Audio only' }).click()
    await captureAndReview(page)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-audio-playback`)

    const afterAudio = await (await page.request.get('/api/chapters')).json()
    const sameDay = afterAudio.filter((row) => String(row.recordedAt).slice(0, 10) === String(saved.recordedAt).slice(0, 10))
    expect(sameDay.length).toBeGreaterThanOrEqual(1)
    expect(afterAudio.filter((row) => row.mode === 'audio').length).toBeGreaterThanOrEqual(1)

    await page.getByRole('button', { name: /Quiet evening/i }).click()
    await expect(page.locator('.parle-chapters__headline', { hasText: 'Quiet evening' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this chapter\?/i)).toBeVisible()
    await shot(page, `${prefix}-delete-confirm`)
    const deleteWait = page.waitForResponse((res) => (
      res.url().includes(`/api/chapters/${saved.id}`)
      && res.request().method() === 'DELETE'
    ))
    await page.getByRole('button', { name: 'Delete chapter' }).click()
    expect((await deleteWait).status()).toBe(200)
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toHaveCount(0)
    await shot(page, `${prefix}-after-delete`)
    await page.reload()
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toHaveCount(0)
    const gone = await page.request.get(`/api/chapters/${saved.id}/media`)
    expect(gone.status()).toBe(404)

    const oversized = await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'application/zip',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'application/zip',
        'x-parle-duration-ms': '1000',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': `invalid-mime-key-${prefix}`,
      },
      data: Buffer.from('nope'),
    })
    expect(oversized.status()).toBe(400)

    const tooLong = await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'video/webm',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-duration-ms': String(8 * 60 * 1000),
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': `too-long-key-${prefix}`,
      },
      data: require('../../lib/parle/chaptersTestWebm').buildWebm({ durationMs: 8 * 60 * 1000 }),
    })
    expect(tooLong.status()).toBe(400)
  })
})

const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.5 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37c5/screenshots')
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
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

async function clearChapters(page) {
  const prior = await page.request.get('/api/chapters')
  if (!prior.ok()) return
  for (const row of await prior.json()) {
    await page.request.delete(`/api/chapters/${row.id}`)
  }
}

const { buildWebm } = require('../../lib/parle/chaptersTestWebm')

function webmBody(mode = 'video') {
  return buildWebm({ durationMs: 1500, tracks: mode === 'audio' ? 'audio' : 'video' })
}

async function seed(page, { title, recordedAt, mode = 'video', key }) {
  const headers = {
    'content-type': mode === 'audio' ? 'audio/webm' : 'video/webm',
    'x-parle-chapter-mode': mode,
    'x-parle-chapter-mime': mode === 'audio' ? 'audio/webm' : 'video/webm',
    'x-parle-duration-ms': '1500',
    'x-parle-recorded-at': recordedAt,
    'x-parle-title': encodeURIComponent(title),
    'x-parle-idempotency-key': key,
  }
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const res = await page.request.post('/api/chapters', { headers, data: webmBody(mode) })
    if (res.status() === 429) {
      await page.waitForTimeout(3500)
      continue
    }
    expect(res.status(), await res.text()).toBe(201)
    return res.json()
  }
  throw new Error(`seed ${key} rate limited`)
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
    if (await page.getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Try again' }).click()
    } else if (!(await page.getByRole('button', { name: 'Start recording' }).isVisible().catch(() => false))) {
      await expect(page.getByRole('button', { name: /Open camera or microphone preview/i })).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    }
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(2200)
    await page.getByRole('button', { name: 'Finish' }).click()
    try {
      await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 8_000 })
      return
    } catch {
      /* retry */
    }
  }
  await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 5_000 })
}

test.describe('P3.7c.5 Chapters hardening', () => {
  test('recording, independent UI delete, unsaved protection, layouts', async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    await clearChapters(page)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-idle`)

    await page.getByRole('radio', { name: 'Video' }).click()
    await captureAndReview(page)
    await shot(page, `${prefix}-review`)
    await page.getByPlaceholder('A few words, if you want').fill('Harbour light')
    const saveWait = page.waitForResponse((res) => res.url().includes('/api/chapters') && res.request().method() === 'POST' && res.status() === 201)
    await page.getByRole('button', { name: 'Save' }).click()
    await saveWait
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-saved-timeline`)
    await shot(page, `${prefix}-playback`)

    await page.getByRole('button', { name: 'Back to capture' }).click()
    await page.getByRole('radio', { name: 'Audio only' }).click()
    await captureAndReview(page)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })

    await seed(page, { title: 'October walk', recordedAt: '2026-10-04T09:15:00.000Z', key: `c5-oct-${prefix}` })
    await seed(page, { title: '', recordedAt: '2026-08-19T12:00:00.000Z', mode: 'audio', key: `c5-aug-${prefix}` })
    for (let i = 0; i < 8; i += 1) {
      await seed(page, {
        title: i % 3 === 0 ? `Longer archive title ${i} that should ellipsize in the row` : `Archive ${i}`,
        recordedAt: `2026-11-0${(i % 8) + 1}T12:00:00.000Z`,
        mode: i % 2 ? 'audio' : 'video',
        key: `c5-bulk-${prefix}-${i}`,
      })
    }
    await page.reload()
    await expect(page.getByText('November 2026')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('October 2026')).toBeVisible()
    await shot(page, `${prefix}-mixed-history`)
    await shot(page, `${prefix}-larger-collection`)

    const listed = await (await page.request.get('/api/chapters')).json()
    expect(listed.length).toBeGreaterThanOrEqual(10)
    const mediaGets = []
    page.on('request', (req) => {
      if (req.url().includes('/api/chapters/') && req.url().includes('/media')) mediaGets.push(req.url())
    })
    await page.locator('.parle-chapters__timeline').evaluate((node) => { node.scrollTop = node.scrollHeight })
    await page.waitForTimeout(500)
    expect(mediaGets.length, 'list scroll must not fetch every recording').toBeLessThan(listed.length)

    const saved = listed.find((row) => row.title === 'Harbour light')
    expect(saved).toBeTruthy()

    await page.getByRole('button', { name: /Harbour light/i }).click()
    await expect(page.locator('.parle-chapters__headline', { hasText: 'Harbour light' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this chapter\?/i)).toBeVisible()
    await shot(page, `${prefix}-delete-confirm`)
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByRole('button', { name: /Harbour light/i })).toHaveCount(1)

    const uiDelete = page.waitForResponse((res) => (
      res.url().includes(`/api/chapters/${saved.id}`)
      && res.request().method() === 'DELETE'
    ))
    await page.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this chapter\?/i)).toBeVisible()
    await page.locator('[data-chapters-confirm="yes"]').click()
    const deleteRes = await uiDelete
    expect(deleteRes.status()).toBe(200)
    await expect(page.getByRole('button', { name: /Harbour light/i })).toHaveCount(0)
    await shot(page, `${prefix}-after-delete`)
    await page.reload()
    await expect(page.getByRole('button', { name: /Harbour light/i })).toHaveCount(0)
    expect((await page.request.get(`/api/chapters/${saved.id}/media`)).status()).toBe(404)
    expect((await page.request.get(`/api/chapters/${saved.id}/thumb`)).status()).toBe(404)

    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-active`)
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    await page.waitForTimeout(2200)
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })
    const historyBtn = page.locator('.parle-chapters__item').first()
    await historyBtn.click()
    await expect(page.getByText(/Leave this recording\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible()

    let failOnce = true
    await page.route('**/api/chapters', async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      if (failOnce) {
        failOnce = false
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
    const retryWait = page.waitForResponse((res) => res.url().includes('/api/chapters') && res.request().method() === 'POST')
    await page.getByRole('button', { name: 'Try saving again' }).click()
    const retryRes = await retryWait
    expect(retryRes.status(), await retryRes.text()).toBe(201)
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })

    const tooLong = await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'video/webm',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-duration-ms': String(8 * 60 * 1000),
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': `c5-long-${prefix}`,
      },
      data: buildWebm({ durationMs: 8 * 60 * 1000 }),
    })
    expect(tooLong.status()).toBe(400)

    const settings = page.getByTitle('Settings')
    if (await settings.isVisible().catch(() => false)) {
      await settings.click()
    } else {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    }
    await page.getByRole('button', { name: 'Delete my account' }).click()
    const accountConfirm = page.locator('[data-account-delete="confirm"]')
    await expect(accountConfirm).toBeVisible()
    await page.locator('.parle-settings-popup__body').evaluate((node) => { node.scrollTop = node.scrollHeight })
    await expect(accountConfirm.getByRole('textbox')).toBeVisible()
    await expect(accountConfirm.getByRole('button', { name: 'Delete account' })).toBeVisible()
    await shot(page, `${prefix}-account-delete-confirm`)
    await page.getByRole('button', { name: 'Cancel' }).click()
  })
})

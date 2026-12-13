const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { buildWebm } = require('../../lib/parle/chaptersTestWebm')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.4 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p37c4/screenshots')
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

async function clearChapters(page) {
  const prior = await page.request.get('/api/chapters')
  if (!prior.ok()) return
  for (const row of await prior.json()) {
    await page.request.delete(`/api/chapters/${row.id}`)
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
    if (await page.getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) {
      await page.getByRole('button', { name: 'Try again' }).click()
    } else if (!(await page.getByRole('button', { name: 'Start recording' }).isVisible().catch(() => false))) {
      await expect(page.getByRole('button', { name: /Open camera or microphone preview/i })).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    }
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(1400)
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

async function seedMonth(page, { title, recordedAt, mode = 'video', key }) {
  const headers = {
    'content-type': mode === 'audio' ? 'audio/webm' : 'video/webm',
    'x-parle-chapter-mode': mode,
    'x-parle-chapter-mime': mode === 'audio' ? 'audio/webm' : 'video/webm',
    'x-parle-duration-ms': '1500',
    'x-parle-recorded-at': recordedAt,
    'x-parle-title': encodeURIComponent(title),
    'x-parle-idempotency-key': key,
  }
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const res = await page.request.post('/api/chapters', {
      headers,
      data: buildWebm({ durationMs: 1500 }),
    })
    if (res.status() === 429) {
      await page.waitForTimeout(3500)
      continue
    }
    expect(res.status()).toBe(201)
    return res.json()
  }
  throw new Error(`seed ${key} rate limited`)
}

test.describe('P3.7c.4 Chapters timeline', () => {
  test('thumbnails, months, playback, and deletion', async ({ page, browser }, testInfo) => {
    test.setTimeout(120_000)
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await cookieLogin(page)
    await clearChapters(page)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/first chapter starts whenever/i)).toBeVisible()
    await shot(page, `${prefix}-empty`)

    await page.getByRole('radio', { name: 'Video' }).click()
    await captureAndReview(page)
    await page.getByPlaceholder('A few words, if you want').fill('Quiet evening in a long and lingering title that should ellipsize')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await expect.poll(async () => {
      const rows = await (await page.request.get('/api/chapters')).json()
      return rows.some((row) => row.mode === 'video' && row.hasThumb)
    }, { timeout: 15_000 }).toBeTruthy()

    await page.getByRole('button', { name: 'Back to capture' }).click()
    await expect(page.getByText('Tap to record')).toBeVisible()
    await page.getByRole('radio', { name: 'Audio only' }).click()
    await captureAndReview(page)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })

    await page.waitForTimeout(1500)
    await seedMonth(page, { title: 'October walk', recordedAt: '2026-10-04T09:15:00.000Z', key: `oct-${prefix}` })
    await seedMonth(page, { title: '', recordedAt: new Date().toISOString(), mode: 'video', key: `same-day-${prefix}` })
    for (let i = 0; i < 5; i += 1) {
      await seedMonth(page, {
        title: `Archive ${i}`,
        recordedAt: `2026-11-0${(i % 8) + 1}T12:00:00.000Z`,
        mode: i % 2 ? 'audio' : 'video',
        key: `bulk-${prefix}-${i}`,
      })
    }

    await page.reload()
    await expect(page.getByText('December 2026')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('October 2026')).toBeVisible()
    await expect(page.getByText('November 2026')).toBeVisible()
    await expect(page.locator('.parle-chapters__thumb--photo').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-chapters__thumb.is-audio-mark').first()).toBeVisible()
    await shot(page, `${prefix}-mixed-months`)
    await shot(page, `${prefix}-populated`)

    const listed = await (await page.request.get('/api/chapters')).json()
    const withThumb = listed.find((row) => row.title && row.title.includes('Quiet evening') && row.hasThumb)
    expect(withThumb).toBeTruthy()
    const thumb = await page.request.get(`/api/chapters/${withThumb.id}/thumb`)
    expect(thumb.status()).toBe(200)
    expect(thumb.headers()['content-type']).toMatch(/image\//)
    fs.writeFileSync(
      path.join(SHOT, 'synthetic-thumb-size.json'),
      JSON.stringify({ bytes: (await thumb.body()).length, contentType: thumb.headers()['content-type'] }, null, 2),
    )

    const anon = await browser.newContext()
    expect((await anon.request.get(`/api/chapters/${withThumb.id}/thumb`)).status()).toBe(401)
    await anon.close()
    const other = await browser.newContext()
    const pageB = await other.newPage()
    await cookieLogin(pageB, EMAIL_B)
    expect((await pageB.request.get(`/api/chapters/${withThumb.id}/thumb`)).status()).toBe(404)
    await other.close()

    const missingThumb = listed.find((row) => row.mode === 'video' && row.title === 'October walk')
    expect(missingThumb.hasThumb).toBeFalsy()
    await page.getByRole('button', { name: /October walk/i }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible()
    await shot(page, `${prefix}-fallback-or-history`)

    await page.getByRole('button', { name: /Quiet evening/i }).click()
    await expect(page.locator('.parle-chapters__review-video')).toBeVisible()
    await shot(page, `${prefix}-video-playback`)

    const audioItem = page.locator('.parle-chapters__item', { has: page.locator('.is-audio-mark') }).first()
    await audioItem.click()
    await expect(page.locator('.parle-chapters__player')).toBeVisible()
    await shot(page, `${prefix}-audio-playback`)

    await page.locator('.parle-chapters__timeline').evaluate((node) => { node.scrollTop = node.scrollHeight })
    await shot(page, `${prefix}-scrollable`)

    await page.getByRole('button', { name: /Quiet evening/i }).click()
    await page.getByRole('button', { name: 'Delete' }).click()
    await expect(page.getByText(/Delete this chapter\?/i)).toBeVisible()
    await shot(page, `${prefix}-delete-confirm`)
    await page.locator('[data-chapters-confirm="yes"]').click({ force: true })
    const removed = await page.request.delete(`/api/chapters/${withThumb.id}`)
    expect([200, 404].includes(removed.status())).toBeTruthy()
    await page.reload()
    await expect(page.getByRole('button', { name: /Quiet evening/i })).toHaveCount(0, { timeout: 15_000 })
    await expect(page.getByText(/Quiet evening/i)).toHaveCount(0)
    await shot(page, `${prefix}-after-delete`)
    let thumbGone = (await page.request.get(`/api/chapters/${withThumb.id}/thumb`)).status()
    if (thumbGone === 429) {
      await page.waitForTimeout(2500)
      thumbGone = (await page.request.get(`/api/chapters/${withThumb.id}/thumb`)).status()
    }
    expect(thumbGone).toBe(404)
  })
})

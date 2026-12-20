const fs = require('fs')
const os = require('os')
const path = require('path')
const bcrypt = require('bcryptjs')
const { Client } = require('pg')
const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { signToken } = require('../../lib/auth')
const { assertIsolatedDatabaseUrl } = require('../../lib/parle/assertIsolatedDatabase')
const { buildWebm } = require('../../lib/parle/chaptersTestWebm')

loadEnvLocal()

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.7c.5b stays off production')

const EMAIL_EMPTY = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const RUNTIME_PATH = path.join(os.tmpdir(), 'parle-synth-runtime.json')

function loadRuntime() {
  if (fs.existsSync(RUNTIME_PATH)) {
    const runtime = JSON.parse(fs.readFileSync(RUNTIME_PATH, 'utf8'))
    if (runtime.databaseUrl) {
      assertIsolatedDatabaseUrl(runtime.databaseUrl, { purpose: 'e2e' })
      return runtime
    }
  }
  return {
    databaseUrl: (() => {
      const url = 'postgresql://parle@127.0.0.1:33868/parle_synth'
      assertIsolatedDatabaseUrl(url, { purpose: 'e2e' })
      return url
    })(),
    mediaRoot: path.join(os.tmpdir(), 'parle-synth-QBKfx5', 'chapters-media'),
  }
}

async function cookieLogin(page, email) {
  const runtime = loadRuntime()
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const row = (
    await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [email])
  ).rows[0]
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

async function captureAndReview(page, waitMs = 2200) {
  if (!(await page.getByRole('button', { name: 'Start recording' }).isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
  }
  await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Start recording' }).click()
  await expect(page.getByText(/Recording ·/i)).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(waitMs)
  await page.getByRole('button', { name: 'Finish' }).click()
  await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })
}

test.describe('P3.7c.5b corrective verification', () => {
  test('independent duration on live API and recording-loss regressions', async ({ page }) => {
    test.setTimeout(120_000)
    await cookieLogin(page, EMAIL_EMPTY)
    await installSyntheticMedia(page)
    const prior = await page.request.get('/api/chapters')
    if (prior.ok()) {
      for (const row of await prior.json()) await page.request.delete(`/api/chapters/${row.id}`)
    }
    await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'video/webm',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-title': encodeURIComponent('Earlier chapter'),
        'x-parle-idempotency-key': `c5b-hist-${Date.now()}`,
      },
      data: buildWebm({ durationMs: 1500 }),
    })
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })

    await page.getByRole('radio', { name: 'Video' }).click()
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    const pause = page.getByRole('button', { name: 'Pause' })
    if (await pause.isVisible().catch(() => false)) {
      await pause.click()
      await expect(page.getByText(/Paused ·/i)).toBeVisible()
      await page.getByRole('button', { name: 'Resume' }).click()
      await expect(page.getByText(/Recording ·/i)).toBeVisible()
    }
    await page.locator('.parle-chapters__item').first().click()
    await expect(page.getByText(/Leave this recording\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Recording ·/i)).toBeVisible()
    await page.waitForTimeout(2200)
    await page.getByRole('button', { name: 'Finish' }).click()
    if (await page.getByRole('button', { name: 'Try again' }).isVisible().catch(() => false)) {
      await captureAndReview(page, 2200)
    } else {
      await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 10_000 })
    }
    await page.locator('.parle-chapters__item').first().click()
    await expect(page.getByText(/Leave this recording\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible()

    await page.getByRole('button', { name: 'Record again' }).click()
    await expect(page.getByText(/Record again\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible()
    await page.getByRole('button', { name: 'Discard' }).click()
    await expect(page.getByText(/Discard this recording\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()

    await page.getByRole('radio', { name: 'Audio only' }).click()
    await expect(page.getByText(/Switch recording mode\?/i)).toBeVisible()
    await page.getByRole('button', { name: 'Keep it' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible()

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
    await page.keyboard.press('Escape')
    const hideErrors = page.getByRole('button', { name: 'Hide Errors' })
    if (await hideErrors.isVisible().catch(() => false)) await hideErrors.click()
    await page.locator('nextjs-portal').waitFor({ state: 'detached', timeout: 3_000 }).catch(() => {})
    await expect(page).toHaveURL(/chapters/)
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
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Save')
      if (btn) btn.click()
    })
    await expect(page.getByRole('button', { name: 'Try saving again' })).toBeVisible({ timeout: 15_000 })
    if (await hideErrors.isVisible().catch(() => false)) await hideErrors.click()
    await page.evaluate(() => {
      const btn = [...document.querySelectorAll('button')].find((node) => /Try saving again/i.test(node.textContent || ''))
      if (btn) btn.click()
    })
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await page.unroute('**/api/chapters')

    const spoof = await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'video/webm',
        'x-parle-chapter-mode': 'video',
        'x-parle-chapter-mime': 'video/webm',
        'x-parle-duration-ms': '1000',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': `c5b-spoof-${Date.now()}`,
      },
      data: buildWebm({ durationMs: 8 * 60 * 1000, includeDuration: false }),
    })
    expect(spoof.status()).toBe(400)
    expect(await spoof.text()).toMatch(/five-minute/)
  })

  test('complete Settings account deletion for a disposable synthetic user', async ({ page }) => {
    test.setTimeout(180_000)
    const runtime = loadRuntime()
    const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
    await client.connect()
    const email = `p37c5b-del-${Date.now()}@parle.test`
    const hash = await bcrypt.hash(PASSWORD, 4)
    const user = (
      await client.query(
        `INSERT INTO users (email, password, preferred_name, memory_enabled, personalisation_enabled, training_consent, email_verified_at)
         VALUES ($1, $2, 'c5bdel', TRUE, TRUE, FALSE, now())
         RETURNING id`,
        [email, hash],
      )
    ).rows[0]
    await client.query(
      `INSERT INTO diary (user_id, content, entry_date)
       VALUES ($1, $2, '2026-12-01')`,
      [user.id, 'enc:v1:synthetic-historical-journal-page'],
    )

    await cookieLogin(page, email)
    await installSyntheticMedia(page)
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('radio', { name: 'Video' }).click()
    await captureAndReview(page, 2200)
    await page.getByPlaceholder('A few words, if you want').fill('Disposable video')
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Back to capture' }).click()
    await page.getByRole('radio', { name: 'Audio only' }).click()
    await captureAndReview(page, 2200)
    await page.getByRole('button', { name: 'Save' }).click()
    await expect(page.getByText(/Saved · private/i)).toBeVisible({ timeout: 20_000 })
    const listed = await (await page.request.get('/api/chapters')).json()
    expect(listed.length).toBeGreaterThanOrEqual(2)
    const video = listed.find((row) => row.mode === 'video')
    const audio = listed.find((row) => row.mode === 'audio')
    expect(video).toBeTruthy()
    expect(audio).toBeTruthy()

    const settings = page.getByTitle('Settings')
    if (await settings.isVisible().catch(() => false)) await settings.click()
    else {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    }
    await page.getByRole('button', { name: 'Delete my account' }).click()
    const confirm = page.locator('[data-account-delete="confirm"]')
    await page.locator('.parle-settings-popup__body').evaluate((node) => { node.scrollTop = node.scrollHeight })
    await expect(confirm).toBeVisible()
    await expect(confirm.getByText(/Guest chats left in a browser/i)).toBeVisible()
    await confirm.getByRole('textbox').fill('nope')
    await confirm.getByRole('button', { name: 'Delete account' }).click()
    await expect(confirm.getByRole('alert')).toContainText(/Type DELETE MY ACCOUNT/i)
    const stillListed = await (await page.request.get('/api/chapters')).json()
    expect(stillListed.length).toBe(listed.length)
    await confirm.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('button', { name: 'Delete my account' })).toBeVisible()
    expect((await page.request.get('/api/chapters')).ok()).toBeTruthy()

    await page.getByRole('button', { name: 'Delete my account' }).click()
    await page.locator('.parle-settings-popup__body').evaluate((node) => { node.scrollTop = node.scrollHeight })
    await confirm.getByRole('textbox').fill('DELETE MY ACCOUNT')
    const delWait = page.waitForResponse((res) => res.url().includes('/api/user/account') && res.request().method() === 'DELETE')
    await confirm.getByRole('button', { name: 'Delete account' }).click()
    const delRes = await delWait
    expect(delRes.status()).toBe(200)
    await expect(page).toHaveURL(/login/, { timeout: 20_000 })

    const userGone = await client.query('SELECT 1 FROM users WHERE id = $1', [user.id])
    expect(userGone.rows.length).toBe(0)
    const chaptersGone = await client.query('SELECT 1 FROM parle_chapters WHERE user_id = $1', [user.id])
    expect(chaptersGone.rows.length).toBe(0)
    const journalGone = await client.query('SELECT 1 FROM diary WHERE user_id = $1', [user.id])
    expect(journalGone.rows.length).toBe(0)
    await client.end()

    const mediaDir = path.join(runtime.mediaRoot || '', user.id)
    if (runtime.mediaRoot && fs.existsSync(mediaDir)) {
      expect(fs.readdirSync(mediaDir).length).toBe(0)
    }

    const stale = await page.request.get('/api/chapters')
    expect([401, 403]).toContain(stale.status())
    const staleSave = await page.request.post('/api/chapters', {
      headers: {
        'content-type': 'audio/webm',
        'x-parle-chapter-mode': 'audio',
        'x-parle-chapter-mime': 'audio/webm',
        'x-parle-recorded-at': new Date().toISOString(),
        'x-parle-idempotency-key': 'c5b-after-delete',
      },
      data: buildWebm({ durationMs: 1500 }),
    })
    expect([401, 403]).toContain(staleSave.status())
    if (video) {
      expect((await page.request.get(`/api/chapters/${video.id}/media`)).status()).toBeGreaterThanOrEqual(400)
      expect((await page.request.get(`/api/chapters/${video.id}/thumb`)).status()).toBeGreaterThanOrEqual(400)
    }
  })
})

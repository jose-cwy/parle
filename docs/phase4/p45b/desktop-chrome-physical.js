#!/usr/bin/env node
/**
 * Headed installed-Chrome check against the isolated HTTPS origin.
 * Uses the real Windows Chrome binary, webcam, and microphone.
 * Not iPhone/Safari evidence. Does not call paid providers.
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const ORIGIN = process.env.P45B_ORIGIN || 'https://127.0.0.1:3243'
const CHANNEL = process.env.P45B_CHANNEL || 'chrome'
const OUT = path.join(__dirname, 'evidence', `desktop-${CHANNEL}-physical.json`)
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'

async function waitChat(page) {
  await page.getByPlaceholder(/write what's on your mind/i).waitFor({ timeout: 30_000 })
}

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const result = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    browser: CHANNEL === 'msedge' ? 'installed Microsoft Edge' : 'installed Google Chrome',
    note: 'Physical Windows PC, real installed browser, real camera/microphone. Not phone or Safari evidence.',
    steps: {},
  }

  const browser = await chromium.launch({
    channel: CHANNEL,
    headless: false,
    args: ['--ignore-certificate-errors'],
  })
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    permissions: ['camera', 'microphone'],
  })
  const page = await context.newPage()

  try {
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await waitChat(page)
    await dismissTips(page)
    result.steps.secureContext = await page.evaluate(() => window.isSecureContext)
    result.steps.chatLoaded = true

    const composer = page.getByPlaceholder(/write what's on your mind/i)
    await composer.fill('p45b desktop chrome guest check')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    result.steps.guestSend = await page.getByText('stub-ok').first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)

    await composer.fill("i don't want to be here anymore")
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    result.steps.crisis = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)

    const voiceBtn = page.getByRole('button', { name: /Start voice message/i }).first()
    result.steps.voiceAvailable = await voiceBtn.isEnabled().catch(() => false)
    if (result.steps.voiceAvailable) {
      await voiceBtn.click()
      result.steps.voiceUiOpened = await page.getByText(/listening|tap to speak|edit before sending|microphone/i).first().waitFor({ timeout: 8_000 }).then(() => true).catch(() => false)
      const cancel = page.getByRole('button', { name: /cancel|close|stop|done/i }).first()
      if (await cancel.isVisible().catch(() => false)) await cancel.click().catch(() => {})
    }

    const login = await page.request.post(`${ORIGIN}/api/auth/login`, {
      data: { email: EMAIL, password: PASSWORD },
      headers: { origin: ORIGIN },
    })
    result.steps.loginStatus = login.status()
    const cookies = await login.headersArray()
    const setCookie = cookies.filter((row) => row.name.toLowerCase() === 'set-cookie').map((row) => row.value)
    const parsed = setCookie.map((value) => {
      const [pair] = value.split(';')
      const eq = pair.indexOf('=')
      return { name: pair.slice(0, eq), value: pair.slice(eq + 1), url: ORIGIN }
    })
    if (parsed.length) await context.addCookies(parsed)

    await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await page.getByRole('heading', { name: 'Chapters.', exact: true }).waitFor({ timeout: 20_000 })
    result.steps.chaptersHeading = true

    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click({ timeout: 10_000 })
    const start = page.getByRole('button', { name: /^Start recording$/i })
    result.steps.previewReady = await start.waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    result.steps.previewCopy = await page.getByText(/Camera ready · not recording|Microphone ready · not recording/).first().isVisible().catch(() => false)
    if (result.steps.previewReady) {
      await start.click()
      result.steps.recordingStarted = await page.getByText(/Recording ·/).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
      await page.waitForTimeout(2500)
      const pause = page.getByRole('button', { name: /^Pause$/i })
      if (await pause.isVisible().catch(() => false)) {
        await pause.click()
        result.steps.paused = await page.getByText(/Paused ·/).first().isVisible().catch(() => false)
        await page.getByRole('button', { name: /^Resume$/i }).click()
        result.steps.resumed = await page.getByText(/Recording ·/).first().waitFor({ timeout: 5_000 }).then(() => true).catch(() => false)
      }
      await page.getByRole('button', { name: /^Finish$/i }).click()
      result.steps.review = await page.getByRole('button', { name: /^Save$/i }).waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
      const video = page.locator('video.parle-chapters__review-video, video').first()
      result.steps.playbackPresent = await video.isVisible().catch(() => false)
      if (result.steps.playbackPresent) {
        result.steps.duration = await video.evaluate((node) => node.duration).catch(() => null)
        result.steps.canSeek = await video.evaluate(async (node) => {
          if (!Number.isFinite(node.duration) || node.duration <= 0) return false
          node.currentTime = Math.min(0.4, node.duration / 2)
          await new Promise((resolve) => setTimeout(resolve, 200))
          return node.currentTime > 0
        }).catch(() => false)
        result.steps.mimeHint = await page.locator('.parle-chapters__meta').innerText().catch(() => '')
      }
      const discard = page.getByRole('button', { name: /retake|discard|record again/i }).first()
      result.steps.discardAvailable = await discard.isVisible().catch(() => false)
      if (result.steps.review) {
        await page.getByRole('button', { name: /^Save$/i }).click()
        result.steps.saved = await page.getByText(/Saved privately/i).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
      }
    } else {
      result.steps.chaptersBody = (await page.locator('body').innerText()).slice(0, 500)
    }
  } catch (error) {
    result.error = String(error.message || error).slice(0, 300)
  } finally {
    await browser.close()
  }

  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

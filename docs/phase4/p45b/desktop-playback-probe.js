#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const ORIGIN = 'https://127.0.0.1:3243'
const CHANNEL = process.env.P45B_CHANNEL || 'chrome'
const OUT = path.join(__dirname, 'evidence', `desktop-${CHANNEL}-playback.json`)

async function cookieLogin(context, page) {
  const login = await page.request.post(`${ORIGIN}/api/auth/login`, {
    data: { email: 'testuser_guest_empty@parle.test', password: 'TestPassword123!' },
    headers: { origin: ORIGIN },
  })
  const cookies = (await login.headersArray())
    .filter((row) => row.name.toLowerCase() === 'set-cookie')
    .map((row) => {
      const [pair] = row.value.split(';')
      const eq = pair.indexOf('=')
      return { name: pair.slice(0, eq), value: pair.slice(eq + 1), url: ORIGIN }
    })
  if (cookies.length) await context.addCookies(cookies)
}

async function inspectVideo(page) {
  const video = page.locator('video').first()
  if (!(await video.isVisible().catch(() => false))) return { present: false }
  return video.evaluate(async (node) => {
    const snapshot = () => ({
      srcKind: String(node.currentSrc || node.src || '').slice(0, 48),
      duration: node.duration,
      readyState: node.readyState,
      networkState: node.networkState,
      videoWidth: node.videoWidth,
      videoHeight: node.videoHeight,
      currentTime: node.currentTime,
      paused: node.paused,
      error: node.error ? { code: node.error.code, message: node.error.message } : null,
    })
    await new Promise((resolve) => {
      if (node.readyState >= 1) return resolve()
      node.addEventListener('loadedmetadata', resolve, { once: true })
      node.addEventListener('error', resolve, { once: true })
      setTimeout(resolve, 4000)
    })
    const afterMeta = snapshot()
    try {
      await node.play()
    } catch (error) {
      afterMeta.playError = String(error.message || error).slice(0, 160)
    }
    await new Promise((resolve) => setTimeout(resolve, 600))
    try {
      node.currentTime = Math.min(0.5, Number.isFinite(node.duration) ? Math.max(node.duration / 2, 0.1) : 0.5)
    } catch (error) {
      afterMeta.seekError = String(error.message || error).slice(0, 160)
    }
    await new Promise((resolve) => setTimeout(resolve, 300))
    return { present: true, afterMeta, afterPlay: snapshot() }
  })
}

async function main() {
  const result = { generatedAt: new Date().toISOString(), channel: CHANNEL, origin: ORIGIN }
  const browser = await chromium.launch({ channel: CHANNEL, headless: false, args: ['--ignore-certificate-errors'] })
  const context = await browser.newContext({
    ignoreHTTPSErrors: true,
    viewport: { width: 1280, height: 800 },
    permissions: ['camera', 'microphone'],
  })
  const page = await context.newPage()
  try {
    await cookieLogin(context, page)
    await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await page.getByRole('heading', { name: 'Chapters.', exact: true }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await page.getByRole('button', { name: /^Start recording$/i }).click({ timeout: 20_000 })
    await page.getByText(/Recording ·/).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(2500)
    await page.getByRole('button', { name: /^Finish$/i }).click()
    await page.getByRole('button', { name: /^Save$/i }).waitFor({ timeout: 15_000 })
    result.reviewPlayback = await inspectVideo(page)
    result.reviewNotice = await page.locator('.parle-chapters__notice, [role="alert"]').allInnerTexts().catch(() => [])
    await page.getByRole('button', { name: /^Save$/i }).click()
    await page.getByText(/SAVED · PRIVATE|Saved · private/i).first().waitFor({ timeout: 20_000 })
    result.savedPlayback = await inspectVideo(page)
    result.savedText = (await page.locator('body').innerText()).slice(0, 400)
  } catch (error) {
    result.error = String(error.message || error).slice(0, 300)
  } finally {
    await browser.close()
  }
  fs.writeFileSync(OUT, JSON.stringify(result, null, 2))
  console.log(JSON.stringify(result, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

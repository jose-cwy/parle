#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const ORIGIN = 'https://127.0.0.1:3243'
const CHANNEL = process.env.P45B_CHANNEL || 'chrome'
const OUT = path.join(__dirname, 'evidence', `desktop-${CHANNEL}-chapters-save.json`)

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
  return login.status()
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
  const uploads = []
  page.on('response', async (res) => {
    if (/\/api\/chapters/.test(res.url())) {
      uploads.push({ url: res.url(), status: res.status(), method: res.request().method() })
    }
  })
  try {
    result.loginStatus = await cookieLogin(context, page)
    await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await page.getByRole('heading', { name: 'Chapters.', exact: true }).waitFor({ timeout: 20_000 })
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    await page.getByRole('button', { name: /^Start recording$/i }).click({ timeout: 20_000 })
    await page.getByText(/Recording ·/).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(2500)
    await page.getByRole('button', { name: /^Finish$/i }).click()
    await page.getByRole('button', { name: /^Save$/i }).waitFor({ timeout: 15_000 })
    const video = page.locator('video').first()
    await video.waitFor({ timeout: 10_000 })
    result.media = await video.evaluate(async (node) => {
      await new Promise((resolve) => {
        if (node.readyState >= 1) return resolve()
        node.addEventListener('loadedmetadata', resolve, { once: true })
        setTimeout(resolve, 3000)
      })
      const before = { duration: node.duration, readyState: node.readyState, videoWidth: node.videoWidth, videoHeight: node.videoHeight }
      try {
        node.currentTime = 0.3
      } catch (error) {
        before.seekError = String(error.message || error)
      }
      await new Promise((resolve) => setTimeout(resolve, 400))
      return { ...before, currentTime: node.currentTime, seeked: node.currentTime > 0, error: node.error ? node.error.code : null }
    })
    await page.getByRole('button', { name: /^Save$/i }).click()
    await page.waitForTimeout(4000)
    result.afterSaveText = (await page.locator('body').innerText()).slice(0, 700)
    result.savedNotice = await page.getByText(/Saved privately/i).isVisible().catch(() => false)
    result.saveError = await page.getByText(/Could not save|Nothing is ready|Try saving again/i).first().innerText().catch(() => null)
    result.uploads = uploads
  } catch (error) {
    result.error = String(error.message || error).slice(0, 300)
    result.uploads = uploads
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

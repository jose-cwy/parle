#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

const ORIGIN = 'https://127.0.0.1:3243'
const CHANNEL = process.env.P45B_CHANNEL || 'chrome'
const OUT = path.join(__dirname, 'evidence', `desktop-${CHANNEL}-audio.json`)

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
    await page.getByRole('radio', { name: /Audio only/i }).click()
    await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
    result.preview = await page.getByText(/Microphone ready · not recording/).waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    await page.getByRole('button', { name: /^Start recording$/i }).click()
    await page.getByText(/Recording ·/).waitFor({ timeout: 10_000 })
    await page.waitForTimeout(2000)
    await page.getByRole('button', { name: /^Finish$/i }).click()
    await page.getByRole('button', { name: /^Save$/i }).waitFor({ timeout: 15_000 })
    const audio = page.locator('audio').first()
    result.review = await audio.evaluate(async (node) => {
      await new Promise((resolve) => {
        if (node.readyState >= 1) return resolve()
        node.addEventListener('loadedmetadata', resolve, { once: true })
        node.addEventListener('error', resolve, { once: true })
        setTimeout(resolve, 4000)
      })
      try { await node.play() } catch (error) { return { playError: String(error.message || error), error: node.error && node.error.message } }
      await new Promise((resolve) => setTimeout(resolve, 700))
      return { duration: node.duration, currentTime: node.currentTime, paused: node.paused, error: node.error ? node.error.message : null }
    })
    await page.getByRole('button', { name: /^Save$/i }).click()
    result.saved = await page.getByText(/SAVED · PRIVATE|Saved · private/i).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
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

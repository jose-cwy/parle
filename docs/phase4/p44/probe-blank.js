#!/usr/bin/env node
const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')

const ORIGIN = process.env.P44_ORIGIN || 'http://127.0.0.1:3222'
const PHASE = process.env.P44_PHASE || 'before'
const EMAIL = 'testuser_guest_empty@parle.test'

async function login(page) {
  await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill('TestPassword123!')
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.waitForURL(/\/(chat|dashboard)/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
}

async function snapshot(page) {
  return page.evaluate(() => {
    const main = document.querySelector('.haven-shell__content, .haven-shell__main, main, .parle-chat-layout')
    const mainText = (main?.innerText || '').replace(/\s+/g, ' ').trim()
    const bodyText = (document.body?.innerText || '').replace(/\s+/g, ' ').trim()
    return {
      url: location.pathname + location.search,
      bodyLen: bodyText.length,
      mainLen: mainText.length,
      mainSample: mainText.slice(0, 70),
      feedback: Boolean(document.querySelector('[data-parle-nav-feedback], .parle-route-shell, .top-progress')),
      busy: Boolean(document.querySelector('[aria-busy="true"]')),
    }
  })
}

async function hop(page, clickName, expectPath) {
  const link = page.getByRole('link', { name: clickName }).first()
  const t0 = Date.now()
  await link.click()
  const timeline = []
  for (const wait of [40, 80, 120, 200, 400]) {
    const elapsed = Date.now() - t0
    if (elapsed < wait) await page.waitForTimeout(wait - elapsed)
    timeline.push({ at: Date.now() - t0, ...(await snapshot(page)) })
  }
  await page.waitForURL(new RegExp(expectPath), { timeout: 15_000 }).catch(() => null)
  return { clickName, expectPath, timeline, done: await snapshot(page) }
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  await login(page)
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(400)
  const hops = []
  hops.push(await hop(page, /^Chapters$/i, '/chapters'))
  hops.push(await hop(page, /^Quotes/i, '/quotes'))
  hops.push(await hop(page, /^Home$/i, '/dashboard'))
  hops.push(await hop(page, /^Chat$/i, '/chat'))
  const home = page.getByRole('link', { name: /^Home$/i }).first()
  if (await home.isVisible().catch(() => false)) {
    hops.push(await hop(page, /^Home$/i, '/dashboard'))
  } else {
    const t0 = Date.now()
    await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
    hops.push({ clickName: 'goto-dashboard', expectPath: '/dashboard', timeline: [{ at: Date.now() - t0, ...(await snapshot(page)) }], done: await snapshot(page) })
  }
  await browser.close()
  return { project: name, hops }
}

async function main() {
  const desktop = await run('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await run('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, phase: PHASE, desktop, mobile }
  const file = path.join(__dirname, PHASE, 'blank-probe.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({ wrote: file }, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

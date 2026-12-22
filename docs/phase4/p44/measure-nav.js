#!/usr/bin/env node
/**
 * Desktop and mobile navigation measurements against an isolated origin.
 * Records first branded paint, loading feedback, and meaningful interaction.
 */
const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')

const ORIGIN = process.env.P44_ORIGIN || 'http://127.0.0.1:3222'
const PHASE = process.env.P44_PHASE || 'before'
const MODE = process.env.P44_MODE || 'next-start'
const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const OUT = path.join(__dirname, PHASE, `nav-${MODE}.json`)
const SHOT = path.join(__dirname, 'browser', PHASE)

const ROUTES = [
  { path: '/', ready: 'text=Start talking', guest: true },
  { path: '/chat', ready: '[aria-label="Message"], textarea, [contenteditable="true"]', guest: true },
  { path: '/dashboard', ready: 'h1', guest: false },
  { path: '/chapters', ready: 'text=Chapters.', guest: false },
  { path: '/quotes', ready: 'h1', guest: false },
  { path: '/journal', ready: 'h1', guest: false },
]

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function login(page) {
  await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.waitForURL(/\/(chat|dashboard)/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
}

async function samplePaint(page) {
  return page.evaluate(() => {
    const body = document.body
    const text = (body?.innerText || '').replace(/\s+/g, ' ').trim()
    const bg = getComputedStyle(body).backgroundColor
    const branded = Boolean(
      document.querySelector('.haven-shell, .parle-chat-layout, .parler-landing, [data-parle-nav-feedback], .parle-route-shell')
      || /parlé|Start talking|Chapters|Quotes|Journal|Settings/i.test(text),
    )
    const loading = Boolean(
      document.querySelector('[data-parle-nav-feedback], .parle-route-shell, .top-progress, [aria-busy="true"]'),
    )
    const blank = text.length < 8 && !branded
    return { textLen: text.length, bg, branded, loading, blank, sample: text.slice(0, 80) }
  })
}

async function measureGoto(page, route, kind) {
  const t0 = Date.now()
  const nav = page.goto(`${ORIGIN}${route.path}`, { waitUntil: 'domcontentloaded' })
  await sleep(100)
  const at100 = await samplePaint(page).catch(() => ({ blank: true, branded: false, loading: false }))
  await sleep(100)
  const at200 = await samplePaint(page).catch(() => ({ blank: true, branded: false, loading: false }))
  await nav
  const afterDom = Date.now() - t0
  let interactiveMs = null
  try {
    await page.locator(route.ready).first().waitFor({ timeout: 20_000 })
    interactiveMs = Date.now() - t0
  } catch {
    interactiveMs = null
  }
  return {
    kind,
    path: route.path,
    at100,
    at200,
    afterDom,
    interactiveMs,
  }
}

async function measureClientNav(page, fromPath, toPath, clickName) {
  await page.goto(`${ORIGIN}${fromPath}`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(400)
  const t0 = Date.now()
  const click = page.getByRole('link', { name: clickName }).first()
  if (await click.isVisible().catch(() => false)) {
    await click.click()
  } else {
    await page.goto(`${ORIGIN}${toPath}`)
  }
  await sleep(100)
  const at100 = await samplePaint(page).catch(() => ({ blank: true }))
  await sleep(100)
  const at200 = await samplePaint(page).catch(() => ({ blank: true }))
  let interactiveMs = null
  try {
    await page.waitForURL(new RegExp(toPath.replace('/', '\\/')), { timeout: 15_000 })
    interactiveMs = Date.now() - t0
  } catch {
    interactiveMs = Date.now() - t0
  }
  return { kind: 'client', fromPath, toPath, at100, at200, interactiveMs }
}

async function runProject(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  const guest = []
  for (const route of ROUTES.filter((row) => row.guest)) {
    guest.push(await measureGoto(page, route, 'cold'))
    guest.push(await measureGoto(page, route, 'warm'))
  }
  await login(page)
  const authed = []
  for (const route of ROUTES.filter((row) => !row.guest)) {
    authed.push(await measureGoto(page, route, 'cold'))
    authed.push(await measureGoto(page, route, 'warm'))
  }
  const hops = []
  hops.push(await measureClientNav(page, '/dashboard', '/chat', /^Chat$/i))
  hops.push(await measureClientNav(page, '/chat', '/chapters', /^Chapters$/i))
  hops.push(await measureClientNav(page, '/chapters', '/quotes', /^Quotes/i))
  hops.push(await measureClientNav(page, '/quotes', '/dashboard', /^Home$/i))
  fs.mkdirSync(SHOT, { recursive: true })
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
  await page.screenshot({ path: path.join(SHOT, `${name}-dashboard.png`) })
  await browser.close()
  return { project: name, guest, authed, hops }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await runProject('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await runProject('mobile', { ...devices['Pixel 5'] })
  const out = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    phase: PHASE,
    mode: MODE,
    desktop,
    mobile,
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({ phase: PHASE, mode: MODE, wrote: OUT }, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

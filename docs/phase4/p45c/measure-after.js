const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = 'http://127.0.0.1:3240'
const VIEWPORTS = [
  { name: '320', width: 320, height: 693, mobile: true },
  { name: '375', width: 375, height: 812, mobile: true },
  { name: '390', width: 390, height: 844, mobile: true },
  { name: '430', width: 430, height: 932, mobile: true },
  { name: 'tablet', width: 768, height: 1024, mobile: false },
  { name: 'desktop', width: 1280, height: 800, mobile: false },
]

async function login(page) {
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value
  await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
}

async function metrics(page) {
  return page.evaluate(() => ({
    overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    clientWidth: document.documentElement.clientWidth,
    scrollWidth: document.documentElement.scrollWidth,
  }))
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const out = { capturedAt: new Date().toISOString(), origin: ORIGIN, surfaces: [] }
  for (const viewport of VIEWPORTS) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.mobile,
      hasTouch: viewport.mobile,
    })
    const page = await context.newPage()
    await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.waitForTimeout(600)
    out.surfaces.push({ viewport: viewport.name, surface: 'landing', ...(await metrics(page)) })

    await login(page)
    await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.getByText(/This is your room/i).waitFor({ timeout: 30_000 })
    out.surfaces.push({ viewport: viewport.name, surface: 'dashboard', ...(await metrics(page)) })

    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        await waitForChatReady(page, { timeout: 45_000 })
        break
      } catch (error) {
        if (attempt === 2) throw error
        await page.reload({ waitUntil: 'domcontentloaded' })
      }
    }
    const mode = await page.locator('.parle-mode-selector__label').first().innerText().catch(() => '')
    const title = await page.locator('.parle-canvas-header__title').first().innerText().catch(() => '')
    out.surfaces.push({
      viewport: viewport.name,
      surface: 'chat',
      ...(await metrics(page)),
      modeLabel: mode,
      title,
    })
    await context.close()
  }
  fs.writeFileSync(path.join(__dirname, 'after-metrics.json'), JSON.stringify(out, null, 2))
  await browser.close()
  process.stdout.write(`P45C_METRICS ${out.surfaces.length}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

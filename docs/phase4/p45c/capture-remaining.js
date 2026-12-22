const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = 'http://127.0.0.1:3240'
const OUT = path.join(__dirname, 'after')

async function login(page) {
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value
  await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
}

async function ready(page) {
  for (let i = 0; i < 3; i += 1) {
    try {
      await waitForChatReady(page, { timeout: 45_000 })
      return
    } catch (error) {
      if (i === 2) throw error
      await page.reload({ waitUntil: 'domcontentloaded' })
    }
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  for (const viewport of [
    { name: '320', width: 320, height: 693, mobile: true },
    { name: '375', width: 375, height: 812, mobile: true },
    { name: '390', width: 390, height: 844, mobile: true },
    { name: '430', width: 430, height: 932, mobile: true },
    { name: 'tablet', width: 768, height: 1024, mobile: false },
    { name: 'desktop', width: 1280, height: 800, mobile: false },
  ]) {
    const context = await browser.newContext({
      viewport: { width: viewport.width, height: viewport.height },
      isMobile: viewport.mobile,
      hasTouch: viewport.mobile,
      deviceScaleFactor: viewport.mobile ? 2 : 1,
    })
    const page = await context.newPage()
    await login(page)
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await ready(page)
    await page.evaluate(() => {
      const scroll = document.querySelector('.parle-chat-main__scroll')
      if (scroll) scroll.scrollTop = scroll.scrollHeight
    })
    await page.waitForTimeout(500)
    await page.screenshot({ path: path.join(OUT, `${viewport.name}-chat.png`) })
    await context.close()
  }

  const guest = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const page = await guest.newPage()
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await ready(page)
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  await page.waitForTimeout(400)
  await page.screenshot({ path: path.join(OUT, '390-guest-chat.png') })
  await guest.close()
  await browser.close()
  fs.writeFileSync(path.join(__dirname, 'after-remaining.json'), JSON.stringify({ capturedAt: new Date().toISOString() }, null, 2))
  process.stdout.write('P45C_REMAINING\n')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

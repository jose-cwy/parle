const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await context.cookies()).find((c) => c.name === 'hs_session')?.value
  await context.addCookies([{ name: 'hs_session', value: token, url: origin }])
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page)
  const info = await page.evaluate(() => {
    const headers = [...document.querySelectorAll('.parle-canvas-header')].map((el) => {
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        display: cs.display,
        height: cs.height,
        minHeight: cs.minHeight,
        grid: cs.gridTemplateAreas,
        rect: { top: r.top, height: r.height, width: r.width },
        html: el.outerHTML.slice(0, 180),
      }
    })
    return { headers, sheets: [...document.styleSheets].length }
  })
  console.log(JSON.stringify(info, null, 2))
  await page.screenshot({ path: 'docs/phase4/p45c/after/debug-header.png' })
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

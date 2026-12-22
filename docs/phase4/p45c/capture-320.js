const path = require('path')
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    viewport: { width: 320, height: 693 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await context.cookies()).find((c) => c.name === 'hs_session')?.value
  await context.addCookies([{ name: 'hs_session', value: token, url: origin }])
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page, { timeout: 60_000 })
  const info = await page.evaluate(() => {
    const mode = document.querySelector('.parle-mode-selector')
    const tools = document.querySelector('.parle-voice-composer__tools')
    return {
      tools: tools ? getComputedStyle(tools).cssText || {
        display: getComputedStyle(tools).display,
        columns: getComputedStyle(tools).gridTemplateColumns,
        justify: getComputedStyle(tools).justifyContent,
      } : null,
      mode: mode ? {
        gridColumn: getComputedStyle(mode).gridColumn,
        justifySelf: getComputedStyle(mode).justifySelf,
        rect: mode.getBoundingClientRect(),
      } : null,
    }
  })
  console.log(JSON.stringify(info, null, 2))
  await page.screenshot({ path: path.join(__dirname, 'after', '320-chat.png') })
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

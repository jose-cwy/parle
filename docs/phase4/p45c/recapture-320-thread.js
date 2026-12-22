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
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1',
  })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await context.cookies()).find((c) => c.name === 'hs_session')?.value
  await context.addCookies([{ name: 'hs_session', value: token, url: origin }])
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page, { timeout: 60_000 })
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const field = page.getByPlaceholder(/or write what's on your mind/i).first()
  await field.fill('I had a long day and I need a quiet place to think.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('stub-ok').last().waitFor({ timeout: 30_000 })
  await page.locator('.parle-reply-generating, [aria-label*="Generating"]').first().waitFor({ state: 'hidden', timeout: 15_000 }).catch(() => {})
  await page.waitForTimeout(800)
  await page.evaluate(() => {
    const scroll = document.querySelector('.parle-chat-main__scroll')
    if (scroll) scroll.scrollTop = scroll.scrollHeight
  })
  await page.screenshot({ path: path.join(__dirname, 'after', '320-chat-thread.png') })
  const css = await page.evaluate(() => {
    const header = document.querySelector('.parle-canvas-header')
    const mode = document.querySelector('.parle-mode-selector__label, .parle-chat-input__mode-trigger')
    return {
      headerDisplay: header ? getComputedStyle(header).display : null,
      headerHeight: header ? Math.round(header.getBoundingClientRect().height) : null,
      mode: mode ? (mode.innerText || '').trim() : null,
      overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    }
  })
  console.log(JSON.stringify(css))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

const path = require('path')
const { chromium } = require('@playwright/test')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page, { timeout: 60_000 })
  const banner = page.getByRole('region', { name: 'Terms and data use notice' })
  await banner.waitFor({ timeout: 20_000 })
  await page.screenshot({ path: path.join(__dirname, 'after', '390-guest-consent.png') })
  const info = await page.evaluate(() => ({
    overflowX: Math.max(0, document.documentElement.scrollWidth - document.documentElement.clientWidth),
    banner: Boolean(document.querySelector('.parle-guest-consent')),
    gotIt: [...document.querySelectorAll('button')].some((el) => /^got it$/i.test((el.textContent || '').trim())),
  }))
  console.log(JSON.stringify(info))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

const path = require('path')
const { chromium } = require('@playwright/test')

async function main() {
  const phase = process.env.P45C_PHASE || 'before'
  const origin = process.env.P45C_ORIGIN || 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
    deviceScaleFactor: 2,
  })
  const page = await context.newPage()
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.evaluate(() => sessionStorage.removeItem('parle_guest_consent'))
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.getByRole('region', { name: 'Terms and data use notice' }).waitFor({ timeout: 45_000 })
  await page.screenshot({ path: path.join(__dirname, phase, '390-guest-consent.png') })
  await browser.close()
  process.stdout.write(`P45C_CONSENT ${phase}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

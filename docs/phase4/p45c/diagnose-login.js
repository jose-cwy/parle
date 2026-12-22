const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  const cookies = await context.cookies()
  const token = cookies.find((c) => c.name === 'hs_session')?.value
  await context.addCookies([{ name: 'hs_session', value: token, url: origin }])
  await page.goto(`${origin}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.waitForTimeout(2500)
  const info = {
    url: page.url(),
    title: await page.title(),
    text: (await page.locator('body').innerText()).replace(/\s+/g, ' ').trim().slice(0, 400),
    cookies: (await context.cookies()).map((c) => ({ name: c.name, domain: c.domain, url: origin })),
  }
  console.log(JSON.stringify(info, null, 2))
  await page.screenshot({ path: 'docs/phase4/p45c/before/debug-dashboard.png' })
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

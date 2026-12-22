const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 } })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await context.cookies()).find((c) => c.name === 'hs_session')?.value
  await context.addCookies([{ name: 'hs_session', value: token, url: origin }])
  page.on('pageerror', (err) => console.log('PAGEERROR', String(err.message || err).slice(0, 240)))
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await page.waitForTimeout(5000)
  const info = await page.evaluate(() => ({
    url: location.href,
    busy: document.querySelector('.parle-chat-layout')?.getAttribute('aria-busy'),
    header: Boolean(document.querySelector('.parle-canvas-header')),
    fields: [...document.querySelectorAll('textarea')].map((node) => ({
      placeholder: node.getAttribute('placeholder'),
      disabled: node.disabled,
      w: node.getBoundingClientRect().width,
      h: node.getBoundingClientRect().height,
    })),
    text: document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 240),
  }))
  console.log(JSON.stringify(info, null, 2))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

const { chromium } = require('@playwright/test')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

async function probe(origin) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  const page = await context.newPage()
  const auth = []
  page.on('response', async (res) => {
    if (res.url().includes('/api/auth/me')) {
      let body = ''
      try { body = await res.text() } catch { body = 'unreadable' }
      auth.push({ status: res.status(), body: body.slice(0, 200) })
    }
  })
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page, { timeout: 60_000 }).catch((error) => ({ error: String(error) }))
  await page.waitForTimeout(3000)
  const info = await page.evaluate(() => ({
    banner: Boolean(document.querySelector('.parle-guest-consent')),
    gotIt: [...document.querySelectorAll('button')].map((el) => (el.textContent || '').trim()).filter((text) => /got it/i.test(text)),
    heading: document.querySelector('h1')?.textContent || null,
  }))
  console.log(JSON.stringify({ origin, auth, info }))
  await browser.close()
}

async function main() {
  await probe('http://127.0.0.1:3220')
  await probe('http://127.0.0.1:3240')
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

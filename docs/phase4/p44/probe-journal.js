#!/usr/bin/env node
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')

async function main() {
  process.env.PLAYWRIGHT_BASE_URL = 'http://127.0.0.1:3222'
  const browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await cookieLogin(page, 'testuser_guest_empty@parle.test')
  await page.goto('http://127.0.0.1:3222/journal', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(2500)
  const info = await page.evaluate(() => ({
    url: location.href,
    text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 300),
    headings: [...document.querySelectorAll('h1,h2')].map((n) => n.textContent),
  }))
  process.stdout.write(`${JSON.stringify(info, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto('http://127.0.0.1:3220/chat')
  await waitForChatReady(page, { timeout: 45_000 })
  await composer(page).fill('guest persist diagnose overlay')
  await page.waitForTimeout(1500)
  const overlay = await page.evaluate(() => [...document.querySelectorAll('.parle-canvas-dialog, [role="dialog"], [role="presentation"]')].map((el) => ({
    className: String(el.className),
    text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 500),
    visible: Boolean(el.offsetWidth || el.offsetHeight),
  })))
  fs.writeFileSync(path.join(__dirname, 'evidence', 'send-overlay-diagnose.json'), JSON.stringify(overlay, null, 2))
  await page.screenshot({ path: path.join(__dirname, 'screenshots', 'desktop-send-overlay.png') })
  process.stdout.write(`${JSON.stringify(overlay, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error).slice(0, 600))
  process.exit(1)
})

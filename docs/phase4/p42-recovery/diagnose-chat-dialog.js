const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')

async function snapshot(page, label) {
  return page.evaluate((label) => {
    const dialogs = [...document.querySelectorAll('[role="dialog"], [role="presentation"], .parle-canvas-dialog, .haven-modal-layer, .parle-onboarding--open')].map((el) => ({
      role: el.getAttribute('role'),
      className: String(el.className),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 500),
      hidden: el.getAttribute('aria-hidden'),
    }))
    const skip = [...document.querySelectorAll('button')].filter((el) => /skip/i.test(el.innerText || el.getAttribute('aria-label') || '')).map((el) => ({
      name: (el.getAttribute('aria-label') || el.innerText || '').trim(),
      className: el.className,
      visible: Boolean(el.offsetWidth || el.offsetHeight),
    }))
    return { label, url: location.href, dialogs, skip }
  }, label)
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto('http://127.0.0.1:3220/', { waitUntil: 'domcontentloaded' })
  await page.getByRole('link', { name: /start talking/i }).first().click()
  await page.waitForURL(/\/chat/, { timeout: 20_000 })
  await page.waitForTimeout(1500)
  const before = await snapshot(page, 'before-dismiss')
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  await page.waitForTimeout(800)
  const afterTerms = await snapshot(page, 'after-terms')
  const skip = page.getByRole('button', { name: /Skip onboarding|Skip for now/i }).first()
  const skipVisible = await skip.isVisible().catch(() => false)
  if (skipVisible) await skip.click({ force: true })
  await page.waitForTimeout(800)
  const afterSkip = await snapshot(page, 'after-skip')
  fs.mkdirSync(path.join(__dirname, 'screenshots'), { recursive: true })
  await page.screenshot({ path: path.join(__dirname, 'screenshots', 'desktop-chat-after-dismiss.png') })
  const out = { before, afterTerms, skipVisible, afterSkip }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'chat-dialog-diagnose.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error).slice(0, 500))
  process.exit(1)
})

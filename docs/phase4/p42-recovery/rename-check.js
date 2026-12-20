const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

async function run(browser, project) {
  const context = project === 'mobile'
    ? await browser.newContext({ ...devices['Pixel 5'] })
    : await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  await cookieLogin(page, 'testuser_a@parle.test')
  await page.goto('http://127.0.0.1:3220/chat')
  await waitForChatReady(page, { timeout: 60_000 })
  const marker = `rename-live-${project}-${Date.now()}`
  await composer(page).fill(marker)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText('stub-ok').first().waitFor({ timeout: 25_000 })
  if (project === 'mobile') {
    const open = page.getByRole('button', { name: /open sidebar/i }).first()
    const sidebarOpen = await page.locator('aside.parle-chat-sidebar--open').count()
    if (!sidebarOpen && await open.isVisible().catch(() => false)) await open.click()
  }
  const group = page.locator('aside[aria-label="Chat sidebar"] .group').first()
  if (await group.count()) await group.hover().catch(() => {})
  const rename = page.locator('[aria-label^="Rename "]').first()
  const count = await page.locator('[aria-label^="Rename "]').count()
  const visible = await rename.isVisible().catch(() => false)
  let saved = false
  const title = `P42R hover rename ${project}`
  if (count) {
    await rename.click({ force: true })
    const input = page.locator('.parle-chat-sidebar__rename-input')
    await input.fill(title)
    await page.keyboard.press('Enter')
    saved = (await page.getByText(title).count()) > 0
  }
  await page.screenshot({ path: path.join(__dirname, 'screenshots', `${project}-rename-hover.png`) })
  await context.close()
  return { project, count, visible, saved }
}

async function main() {
  process.env.PLAYWRIGHT_BASE_URL = 'http://127.0.0.1:3220'
  process.env.PARLE_RUNTIME_JSON = process.env.PARLE_RUNTIME_JSON || path.join(require('os').tmpdir(), 'parle-synth-runtime.json')
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = await run(browser, 'desktop')
  const mobile = await run(browser, 'mobile')
  await browser.close()
  const out = { generatedAt: new Date().toISOString(), desktop, mobile }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'rename-check.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error).slice(0, 700))
  process.exit(1)
})

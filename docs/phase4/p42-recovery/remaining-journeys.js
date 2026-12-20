const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = 'http://127.0.0.1:3220'
const EMAIL = 'testuser_a@parle.test'
const PASSWORD = 'TestPassword123!'

async function shot(page, name) {
  fs.mkdirSync(path.join(__dirname, 'screenshots'), { recursive: true })
  await page.screenshot({ path: path.join(__dirname, 'screenshots', `${name}.png`) })
}

async function dismiss(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const skip = page.getByRole('button', { name: /Skip onboarding|Skip for now/i }).first()
  if (await skip.isVisible().catch(() => false)) await skip.click()
  const notNow = page.getByRole('button', { name: /^Not now$/i }).first()
  if (await notNow.isVisible().catch(() => false)) {
    await notNow.click({ force: true })
    await page.locator('.parle-canvas-dialog').waitFor({ state: 'hidden', timeout: 5_000 }).catch(() => {})
  }
}

async function clickSend(page) {
  await dismiss(page)
  try {
    await page.getByRole('button', { name: 'Send', exact: true }).click({ timeout: 8_000 })
  } catch (error) {
    const overlay = await page.evaluate(() => [...document.querySelectorAll('.parle-canvas-dialog, [role="dialog"], [role="presentation"]')].map((el) => ({
      className: String(el.className),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 300),
    })))
    throw new Error(`send_blocked ${JSON.stringify(overlay)}`)
  }
}

async function openSidebarIfNeeded(page, project) {
  const sidebar = page.locator('aside[aria-label="Chat sidebar"]')
  const alreadyOpen = await sidebar.evaluate((el) => el.classList.contains('parle-chat-sidebar--open') || getComputedStyle(el).transform === 'none' && el.getBoundingClientRect().width > 40).catch(() => false)
  if (alreadyOpen) return
  const open = page.getByRole('button', { name: /open sidebar/i }).first()
  if (await open.isVisible().catch(() => false)) await open.click({ force: true })
  if (project !== 'mobile') {
    const expand = page.getByRole('button', { name: /Expand sidebar|Open sidebar/i }).first()
    if (await expand.isVisible().catch(() => false)) await expand.click({ force: true }).catch(() => {})
  }
}

async function newChat(page, project) {
  await dismiss(page)
  await openSidebarIfNeeded(page, project)
  const candidates = [
    page.getByRole('button', { name: /^New chat$/i }),
    page.locator('button.parle-chat-sidebar__new-chat'),
    page.getByRole('button', { name: /New Chat/i }),
  ]
  for (const loc of candidates) {
    const visible = loc.filter({ visible: true }).first()
    if (await visible.isVisible().catch(() => false)) {
      await visible.click()
      return true
    }
  }
  return false
}

async function uiLogin(page) {
  await page.goto(`${ORIGIN}/login`)
  const email = page.locator('input[type="email"], input[name="email"]').first()
  const password = page.locator('input[type="password"]').first()
  await email.fill(EMAIL)
  await password.fill(PASSWORD)
  await page.getByRole('button', { name: /log in|sign in/i }).click()
  await page.waitForURL(/\/(dashboard|welcome|chat)/, { timeout: 30_000 })
  return page.url()
}

async function run(browser, project) {
  const context = project === 'mobile'
    ? await browser.newContext({ ...devices['Pixel 5'] })
    : await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  const result = { project }

  await page.goto(`${ORIGIN}/chat`)
  await waitForChatReady(page, { timeout: 45_000 })
  await dismiss(page)
  const guestMarker = `p42r-mobileguest-${project}-${Date.now()}`
  await composer(page).fill(`guest persist ${guestMarker}`)
  await clickSend(page)
  await page.getByText('stub-ok').first().waitFor({ timeout: 25_000 })
  await page.reload()
  await waitForChatReady(page, { timeout: 45_000 })
  await dismiss(page)
  result.guestPersistence = {
    markerAfterReload: await page.getByText(guestMarker).count(),
    stubAfterReload: await page.getByText('stub-ok').count(),
  }
  result.newChatClicked = await newChat(page, project)
  await waitForChatReady(page, { timeout: 45_000 })
  result.newChatClearedMarker = (await page.getByText(guestMarker).count()) === 0
  await shot(page, `${project}-new-chat`)

  result.loginUrl = await uiLogin(page)
  await page.waitForTimeout(1500)
  await shot(page, `${project}-after-login`)
  const logout = page.getByRole('button', { name: /log out/i }).or(page.getByRole('link', { name: /log out/i }))
  if (!(await logout.first().isVisible().catch(() => false))) {
    if (project === 'mobile') {
      const menu = page.getByRole('button', { name: /Account menu|Open sidebar/i }).first()
      if (await menu.isVisible().catch(() => false)) await menu.click()
    }
  }
  result.logoutVisible = await logout.first().isVisible().catch(() => false)
  if (result.logoutVisible) {
    await logout.first().click()
    await page.waitForTimeout(800)
  }
  const me = await page.request.get(`${ORIGIN}/api/auth/me`)
  const meBody = await me.json().catch(() => ({}))
  result.logoutClearedUser = !meBody.user

  await cookieLogin(page, EMAIL)
  await page.goto(`${ORIGIN}/chat`)
  await waitForChatReady(page, { timeout: 45_000 })
  await page.waitForTimeout(800)
  await dismiss(page)
  await shot(page, `${project}-after-import-dismiss`)
  const marker = `p42r-switch-${project}-${Date.now()}`
  await composer(page).fill(`switch persist ${marker}`)
  await clickSend(page)
  await page.getByText('stub-ok').first().waitFor({ timeout: 25_000 })

  const menuBtn = page.getByRole('button', { name: /conversation actions|more|chat menu|options/i }).first()
  const headerMenu = page.locator('button[aria-label*="menu" i], button[aria-label*="More" i]').first()
  if (await headerMenu.isVisible().catch(() => false)) await headerMenu.click()
  else if (await menuBtn.isVisible().catch(() => false)) await menuBtn.click()
  await openSidebarIfNeeded(page, project)
  const rename = page.getByRole('button', { name: /Rename/i }).filter({ visible: true }).first()
  result.renameVisible = await rename.isVisible().catch(() => false)
  if (result.renameVisible) {
    await rename.click()
    const field = page.getByRole('textbox').last()
    await field.fill(`P42R ${project} title`)
    await page.keyboard.press('Enter')
    result.renameSaved = (await page.getByText(`P42R ${project} title`).count()) > 0
    await shot(page, `${project}-renamed`)
  }

  result.newChatAfterRename = await newChat(page, project)
  await waitForChatReady(page, { timeout: 45_000 })
  result.switchedAway = (await page.getByText(marker).count()) === 0
  await openSidebarIfNeeded(page, project)
  const history = page.getByText(`P42R ${project} title`).or(page.getByText(marker)).first()
  result.historyVisible = await history.isVisible().catch(() => false)
  if (result.historyVisible) {
    await history.click()
    await page.getByText(marker).first().waitFor({ timeout: 15_000 })
    result.switchRestored = true
  } else {
    result.switchRestored = false
  }
  await shot(page, `${project}-switched-back`)

  await page.goto(`${ORIGIN}/dashboard`)
  if (project === 'mobile') {
    await page.getByRole('button', { name: 'Account menu' }).click()
    const settingsItem = page.getByRole('button', { name: /^Settings$/i }).or(page.getByText(/^Settings$/))
    if (await settingsItem.first().isVisible().catch(() => false)) await settingsItem.first().click()
  } else {
    await page.getByRole('button', { name: 'Settings' }).first().click()
  }
  const dialog = page.getByRole('dialog').filter({ hasText: 'Settings' }).first()
  await dialog.waitFor({ timeout: 15_000 })
  await page.keyboard.press('Escape')
  await page.waitForTimeout(400)
  result.settingsRestored = await page.evaluate(() => ((document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.innerText)) || '').trim().slice(0, 80))
  await shot(page, `${project}-settings-escape`)

  await context.close()
  return result
}

async function main() {
  process.env.PLAYWRIGHT_BASE_URL = ORIGIN
  process.env.PARLE_RUNTIME_JSON = process.env.PARLE_RUNTIME_JSON || path.join(require('os').tmpdir(), 'parle-synth-runtime.json')
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = await run(browser, 'desktop')
  fs.writeFileSync(path.join(__dirname, 'evidence', 'remaining-journeys-desktop.json'), JSON.stringify(desktop, null, 2))
  const mobile = await run(browser, 'mobile')
  await browser.close()
  const out = { generatedAt: new Date().toISOString(), desktop, mobile }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'remaining-journeys.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error).slice(0, 900))
  process.exit(1)
})

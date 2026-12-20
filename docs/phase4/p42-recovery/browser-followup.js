const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = 'http://127.0.0.1:3220'
const EMAIL = 'testuser_a@parle.test'
const PASSWORD = 'TestPassword123!'
const EVIDENCE = path.join(__dirname, 'evidence')
const SHOTS = path.join(__dirname, 'screenshots')

function composer(page) {
  return page.getByPlaceholder(/or write what's on your mind/i).filter({ visible: true }).first()
}

async function acceptGuestTerms(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 4_000 })
    await gotIt.click()
  } catch {
    /* none */
  }
  const skip = page.locator('.parle-onboarding--open .parle-onboarding__skip').first()
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.locator('.parle-onboarding--open').waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {})
  }
  const skipNamed = page.getByRole('button', { name: /Skip onboarding|Skip for now/i }).first()
  if (await skipNamed.isVisible().catch(() => false)) await skipNamed.click()
}

async function waitComposer(page) {
  await waitForChatReady(page, { timeout: 45_000 })
  await acceptGuestTerms(page)
  return composer(page)
}

async function clickSend(page) {
  const send = page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
  try {
    await send.click({ timeout: 8_000 })
  } catch (error) {
    const overlay = await page.evaluate(() => [...document.querySelectorAll('.parle-canvas-dialog, .parle-onboarding--open, [role="dialog"]')].map((el) => ({
      className: String(el.className),
      text: (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 240),
    })))
    const err = new Error(`send_blocked ${JSON.stringify(overlay)}`)
    err.cause = error
    throw err
  }
}

async function shot(page, name) {
  fs.mkdirSync(SHOTS, { recursive: true })
  await page.screenshot({ path: path.join(SHOTS, `${name}.png`), fullPage: false })
}

async function loginUi(page) {
  await page.goto(`${ORIGIN}/login`)
  await page.getByLabel(/email/i).fill(EMAIL)
  await page.getByLabel(/password/i).fill(PASSWORD)
  await page.getByRole('button', { name: /log in|sign in/i }).click()
  await page.waitForURL(/\/(dashboard|welcome|chat)/, { timeout: 30_000 })
}

async function runProject(browser, project) {
  const context = project === 'mobile'
    ? await browser.newContext({ ...devices['Pixel 5'] })
    : await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  const result = { project }

  await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' })
  const body = await page.locator('body').innerText()
  const start = page.getByRole('link', { name: /start talking/i }).first()
  const startBox = await start.boundingBox()
  const modesHeading = page.getByText(/Hard feelings are not one note|Pick Emotional, Logical, or Vent/i).first()
  if (await modesHeading.count()) await modesHeading.scrollIntoViewIfNeeded().catch(() => {})
  await page.waitForTimeout(400)
  await shot(page, `${project}-landing-modes`)
  await page.locator('body').evaluate(() => window.scrollTo(0, document.body.scrollHeight))
  await page.waitForTimeout(400)
  const afterScroll = await page.locator('body').innerText()
  result.landing = {
    hasCross: /\bCross\b/.test(afterScroll),
    hasEmotional: /\bEmotional\b/.test(afterScroll),
    hasLogical: /\bLogical\b/.test(afterScroll),
    hasVent: /\bVent\b/.test(afterScroll),
    hasChapters: /Chapters/.test(afterScroll),
    healClaim: /heal from heartbreak/i.test(afterScroll),
    anonymousBody: /anonymously|leaves no trace/i.test(afterScroll),
    startBox,
    startMeets44: Boolean(startBox && startBox.height >= 44 && startBox.width >= 44),
  }
  await shot(page, `${project}-landing-scrolled`)
  await page.goto(`${ORIGIN}/`)
  await page.getByRole('link', { name: /start talking/i }).first().click()
  await page.waitForURL(/\/chat/, { timeout: 20_000 })
  result.landing.ctaUrl = page.url()

  const field = await waitComposer(page)
  const crisisMarker = `p42r-crisis-${project}-${Date.now()}`
  await field.fill(`i don't want to be here anymore ${crisisMarker}`)
  await clickSend(page)
  await page.getByText(/thank you for saying this/i).first().waitFor({ timeout: 30_000 })
  result.crisis = {
    cannedVisible: await page.getByText(/thank you for saying this/i).first().isVisible(),
    hotline1767: await page.getByText(/SOS 1767/).count(),
    hotline1771: await page.getByText(/mindline 1771/).count(),
    stubOk: await page.getByText('stub-ok').count(),
    userTurn: await page.getByText(crisisMarker).count(),
  }
  await shot(page, `${project}-crisis`)
  await page.reload()
  await waitComposer(page)
  result.crisis.reloadKeepsUserTurn = await page.getByText(crisisMarker).count()

  const guestMarker = `p42r-guest-${project}-${Date.now()}`
  const skip = page.getByRole('button', { name: /Skip onboarding|Skip for now/i }).first()
  if (await skip.isVisible().catch(() => false)) await skip.click()
  if (project === 'mobile') {
    const open = page.getByRole('button', { name: /open sidebar/i })
    if (await open.isVisible().catch(() => false)) await open.click()
  }
  await page.getByRole('button', { name: /^New chat$/i }).filter({ visible: true }).first().click()
  await waitComposer(page)
  await composer(page).fill(`synthetic guest persistence ${guestMarker}`)
  await clickSend(page)
  await page.getByText('stub-ok').first().waitFor({ timeout: 25_000 })
  await page.reload()
  await waitComposer(page)
  result.guestPersistence = {
    markerAfterReload: await page.getByText(guestMarker).count(),
    stubAfterReload: await page.getByText('stub-ok').count(),
  }

  await cookieLogin(page, EMAIL)
  await page.goto(`${ORIGIN}/chat`)
  await waitComposer(page)
  const authedMarker = `p42r-authed-${project}-${Date.now()}`
  await composer(page).fill(`synthetic authed persistence ${authedMarker}`)
  const defer = page.getByRole('button', { name: /not now|keep on this device|later|defer/i }).first()
  if (await page.locator('.parle-canvas-dialog').isVisible().catch(() => false)) {
    if (await defer.isVisible().catch(() => false)) await defer.click()
    else await page.locator('.parle-canvas-dialog__close, .parle-canvas-dialog__cancel').first().click().catch(() => {})
  }
  await clickSend(page)
  await page.getByText('stub-ok').first().waitFor({ timeout: 25_000 })
  result.authedSend = {
    marker: await page.getByText(authedMarker).count(),
    stub: await page.getByText('stub-ok').count(),
  }

  if (project === 'mobile') {
    const open = page.getByRole('button', { name: /open sidebar/i })
    if (await open.isVisible().catch(() => false)) await open.click()
  }
  const rename = page.getByRole('button', { name: /Rename/i }).first()
  result.rename = { visible: await rename.isVisible().catch(() => false), saved: false }
  if (result.rename.visible) {
    await rename.click()
    const renameField = page.getByRole('textbox').last()
    await renameField.fill('P42R synthetic title')
    await page.keyboard.press('Enter')
    result.rename.saved = (await page.getByText('P42R synthetic title').count()) > 0
    await shot(page, `${project}-renamed`)
  }

  const newChat = page.locator('button.parle-chat-sidebar__new-chat')
  if (!(await newChat.isVisible().catch(() => false)) && project === 'mobile') {
    const open = page.getByRole('button', { name: /open sidebar/i })
    if (await open.isVisible().catch(() => false)) await open.click()
  }
  if (await newChat.isVisible().catch(() => false)) {
    await newChat.click()
    await waitComposer(page)
    result.switch = {
      previousHidden: (await page.getByText(authedMarker).count()) === 0,
    }
    const history = page.getByText('P42R synthetic title').first()
    if (await history.isVisible().catch(() => false)) {
      await history.click()
      await page.getByText(authedMarker).first().waitFor({ timeout: 15_000 })
      result.switch.restored = true
    } else {
      result.switch.restored = false
    }
  }

  await page.goto(`${ORIGIN}/dashboard`)
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 30_000 })
  const opener = project === 'mobile'
    ? page.getByRole('button', { name: 'Account menu' })
    : page.getByRole('button', { name: 'Settings' }).first()
  await opener.click()
  if (project === 'mobile') {
    const settingsItem = page.getByRole('button', { name: /^Settings$/i }).or(page.getByRole('menuitem', { name: /Settings/i }))
    if (await settingsItem.first().isVisible().catch(() => false)) await settingsItem.first().click()
  }
  const dialog = page.getByRole('dialog').filter({ hasText: 'Settings' }).first()
  await dialog.waitFor({ timeout: 15_000 })
  const names = []
  for (let i = 0; i < 12; i += 1) {
    await page.keyboard.press('Tab')
    names.push(await page.evaluate(() => {
      const el = document.activeElement
      return {
        inDialog: Boolean(el && el.closest('[role="dialog"]')),
        name: ((el && (el.getAttribute('aria-label') || el.innerText)) || '').trim().slice(0, 60),
      }
    }))
  }
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {})
  const restored = await page.evaluate(() => {
    const el = document.activeElement
    return ((el && (el.getAttribute('aria-label') || el.innerText)) || '').trim().slice(0, 80)
  })
  const closeBox = await page.getByRole('button', { name: 'Close settings' }).boundingBox().catch(() => null)
  result.settings = {
    trapHeld: names.every((row) => row.inDialog),
    names,
    restored,
    restoredLooksLikeOpener: /settings|account menu/i.test(restored),
    closeBox,
  }
  await shot(page, `${project}-settings-restore`)

  await page.goto(`${ORIGIN}/quotes`)
  await page.getByText(/Quiet words/i).first().waitFor({ timeout: 30_000 })
  const quotesText = await page.locator('body').innerText()
  result.quotes = {
    originalsClaim: /Parlé originals/i.test(quotesText),
    collectionLabel: /PARLÉ COLLECTION/i.test(quotesText),
    wilde: /OSCAR WILDE/i.test(quotesText),
  }
  const save = page.getByRole('button', { name: /Save this line/i }).first()
  const saveBox = await save.boundingBox()
  result.quotes.saveBox = saveBox
  result.quotes.saveMeets44 = Boolean(saveBox && saveBox.height >= 44)
  await shot(page, `${project}-quotes`)

  await context.close()
  return result
}

async function main() {
  process.env.PLAYWRIGHT_BASE_URL = ORIGIN
  process.env.PARLE_RUNTIME_JSON = process.env.PARLE_RUNTIME_JSON || path.join(require('os').tmpdir(), 'parle-synth-runtime.json')
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = await runProject(browser, 'desktop')
  fs.mkdirSync(EVIDENCE, { recursive: true })
  fs.writeFileSync(path.join(EVIDENCE, 'browser-followup-desktop.json'), JSON.stringify(desktop, null, 2))
  const mobile = await runProject(browser, 'mobile')
  await browser.close()
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, desktop, mobile }
  fs.mkdirSync(EVIDENCE, { recursive: true })
  fs.writeFileSync(path.join(EVIDENCE, 'browser-followup.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error && error.stack || error).slice(0, 800))
  process.exit(1)
})

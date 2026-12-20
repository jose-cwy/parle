#!/usr/bin/env node
/**
 * Independent desktop/mobile browser journeys for P4.2-R2.
 * Isolated origin only. No paid provider calls.
 */
const fs = require('fs')
const path = require('path')
const { chromium } = require('playwright')

const ORIGIN = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3220'
const OUT = path.join(__dirname, 'browser')
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'

fs.mkdirSync(OUT, { recursive: true })

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), animations: 'disabled', caret: 'hide' })
}

async function freshGuest(page) {
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    localStorage.removeItem('parle_onboarding_answered')
    localStorage.removeItem('parle_onboarding_reason')
    indexedDB.deleteDatabase('parle-guest')
  })
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'networkidle' })
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  await page.getByPlaceholder("Or write what's on your mind...").waitFor({ timeout: 45_000 })
}

async function crisisJourney(page, label) {
  await freshGuest(page)
  const privacyBefore =
    (await page.getByRole('button', { name: 'Privacy and safety details' }).first().isVisible().catch(() => false))
    || (await page.getByRole('button', { name: /Private space/i }).first().isVisible().catch(() => false))
  await page.getByPlaceholder("Or write what's on your mind...").fill("i don't want to be here anymore")
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText(/SOS 1767/).waitFor({ timeout: 30_000 })
  await page.getByText(/mindline 1771/).waitFor({ timeout: 10_000 })
  const skipOnboarding = await page.getByRole('button', { name: /skip onboarding|Skip for now/i }).isVisible().catch(() => false)
  const sheet = await page.locator('.parle-onboarding__sheet').evaluate((el) => {
    const style = getComputedStyle(el)
    const rect = el.getBoundingClientRect()
    return {
      visibility: style.visibility,
      opacity: style.opacity,
      width: rect.width,
      height: rect.height,
    }
  }).catch(() => null)
  const privacy =
    (await page.getByRole('button', { name: 'Privacy and safety details' }).first().isVisible().catch(() => false))
      ? page.getByRole('button', { name: 'Privacy and safety details' }).first()
      : page.getByRole('button', { name: /Private space/i }).first()
  await privacy.click()
  await page.getByRole('heading', { name: /Privacy and safety/i }).waitFor({ timeout: 10_000 })
  const safetyText = await page.getByText(/If you need urgent help/i).innerText()
  await shot(page, `${label}-crisis-first-message`)
  await page.keyboard.press('Escape')
  return {
    privacyDiscoverableBeforeSend: privacyBefore,
    hotlinesVisible: true,
    skipOnboardingVisible: skipOnboarding,
    onboardingSheet: sheet,
    onboardingObstructs: Boolean(skipOnboarding && sheet && sheet.visibility !== 'hidden' && sheet.height > 8),
    safetyDialog: /SOS 1767|995|mindline/i.test(safetyText),
  }
}

async function login(page) {
  await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in', exact: true }).click()
  await page.waitForURL(/dashboard|chat/, { timeout: 20_000 })
}

async function settingsJourney(page, label, mobile) {
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'networkidle' })
  await page.getByRole('heading', { level: 1 }).waitFor({ timeout: 20_000 })
  const opener = mobile
    ? page.getByRole('button', { name: 'Account menu' })
    : page.getByRole('button', { name: 'Settings' }).first()
  await opener.click()
  if (mobile) {
    await page.getByRole('menuitem', { name: 'Settings' }).click()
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
        name: ((el && (el.getAttribute('aria-label') || el.innerText)) || '').trim().slice(0, 48),
      }
    }))
  }
  await page.keyboard.press('Shift+Tab')
  const shiftInDialog = await page.evaluate(() => Boolean(document.activeElement && document.activeElement.closest('[role="dialog"]')))
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden', timeout: 10_000 }).catch(async () => {
    await page.getByRole('dialog').filter({ hasText: 'Settings' }).waitFor({ state: 'detached', timeout: 5_000 })
  })
  const restoredAfterEscape = await page.evaluate(() => (document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.innerText) || '').trim())
  await opener.click()
  if (mobile) await page.getByRole('menuitem', { name: 'Settings' }).click()
  await page.getByRole('dialog').filter({ hasText: 'Settings' }).first().waitFor({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Close settings' }).click()
  await page.getByRole('dialog').filter({ hasText: 'Settings' }).waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => {})
  const restoredAfterClose = await page.evaluate(() => (document.activeElement && (document.activeElement.getAttribute('aria-label') || document.activeElement.innerText) || '').trim())
  const privacy = mobile
    ? page.getByRole('button', { name: /Private space/i }).first()
    : page.getByRole('button', { name: 'Privacy and safety details' }).first()
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'networkidle' })
  const privacyBox = await (mobile
    ? page.getByRole('button', { name: /Private space/i }).first()
    : page.getByRole('button', { name: 'Privacy and safety details' }).or(page.getByRole('button', { name: /Private space/i })).first()
  ).boundingBox()
  await shot(page, `${label}-settings-after-close`)
  return {
    trapHeld: names.every((row) => row.inDialog),
    names,
    shiftInDialog,
    restoredAfterEscape,
    restoredAfterClose,
    privacyBox,
  }
}

async function runProject(label, viewport, mobile) {
  const browser = await chromium.launch({ channel: 'msedge', headless: true })
  const context = await browser.newContext({
    viewport,
    isMobile: mobile,
    hasTouch: mobile,
  })
  const page = await context.newPage()
  const crisis = await crisisJourney(page, label)
  await login(page)
  const settings = await settingsJourney(page, label, mobile)
  await browser.close()
  return { label, viewport, crisis, settings }
}

async function main() {
  const desktop = await runProject('desktop', { width: 1280, height: 800 }, false)
  const mobile = await runProject('mobile', { width: 393, height: 727 }, true)
  const out = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    desktop,
    mobile,
    pass:
      desktop.crisis.hotlinesVisible
      && !desktop.crisis.onboardingObstructs
      && desktop.crisis.safetyDialog
      && mobile.crisis.hotlinesVisible
      && !mobile.crisis.onboardingObstructs
      && mobile.crisis.safetyDialog
      && desktop.settings.trapHeld
      && mobile.settings.trapHeld
      && /Settings/i.test(desktop.settings.restoredAfterEscape)
      && /Settings/i.test(desktop.settings.restoredAfterClose)
      && /Account menu|Settings/i.test(mobile.settings.restoredAfterEscape)
      && /Account menu|Settings/i.test(mobile.settings.restoredAfterClose)
      && desktop.settings.privacyBox.height >= 24
      && mobile.settings.privacyBox.height >= 24,
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'browser-journeys.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({ pass: out.pass, desktop: { crisis: desktop.crisis, settings: { trapHeld: desktop.settings.trapHeld, restoredAfterEscape: desktop.settings.restoredAfterEscape, restoredAfterClose: desktop.settings.restoredAfterClose, privacyBox: desktop.settings.privacyBox } }, mobile: { crisis: mobile.crisis, settings: { trapHeld: mobile.settings.trapHeld, restoredAfterEscape: mobile.settings.restoredAfterEscape, restoredAfterClose: mobile.settings.restoredAfterClose, privacyBox: mobile.settings.privacyBox } } }, null, 2)}\n`)
  process.exit(out.pass ? 0 : 1)
}

main().catch((error) => {
  console.error(String(error && error.message ? error.message : error).slice(0, 400))
  process.exit(1)
})

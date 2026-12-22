#!/usr/bin/env node
/**
 * Supporting-feature failure journeys on isolated production-mode origin.
 * Intercepts persistence APIs. Does not call a paid provider.
 */
const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')

const ORIGIN = process.env.P44_ORIGIN || 'http://127.0.0.1:3222'
process.env.PLAYWRIGHT_BASE_URL = ORIGIN
const EMAIL = 'testuser_guest_empty@parle.test'
const OUT = path.join(__dirname, 'evidence', 'supporting-failures.json')

async function run(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: ORIGIN })
  const page = await context.newPage()
  const results = {}

  await cookieLogin(page, EMAIL)

  await page.route('**/api/quotes/favorites', (route) => {
    if (route.request().method() === 'POST' || route.request().method() === 'DELETE') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
    }
    return route.continue()
  })
  await page.goto(`${ORIGIN}/quotes`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: /Quiet words/i }).waitFor({ timeout: 20_000 })
  const ribbon = page.getByRole('button', { name: /Save this line|Keep this line|Remove saved line/i }).first()
  const savedBefore = await page.getByRole('button', { name: /Saved/i }).innerText().catch(() => '')
  await ribbon.click()
  await page.getByRole('alert').filter({ hasText: /Could not update that saved line/i }).waitFor({ timeout: 10_000 })
  const savedAfter = await page.getByRole('button', { name: /Saved/i }).innerText().catch(() => '')
  results.quotes = {
    errorVisible: true,
    savedBefore,
    savedAfter,
    unchanged: savedBefore === savedAfter,
  }
  await page.unroute('**/api/quotes/favorites')

  await page.route('**/api/journal/**', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Could not remove this page. Try again.' }),
      })
    }
    return route.continue()
  })
  await page.goto(`${ORIGIN}/journal`, { waitUntil: 'domcontentloaded' })
  try {
    await page.locator('h1, .haven-journal__mobile-hint, .parle-route-shell__copy').filter({ hasText: /Pages you already wrote|Tap a day to read a written page|Opening past writing/i }).locator('visible=true').first().waitFor({ timeout: 20_000 })
  } catch (error) {
    const dump = { url: page.url(), sample: (await page.locator('body').innerText()).slice(0, 400) }
    fs.mkdirSync(path.dirname(OUT), { recursive: true })
    fs.writeFileSync(path.join(__dirname, 'evidence', `journal-load-${name}.json`), JSON.stringify(dump, null, 2))
    throw error
  }
  await page.locator('h1, .haven-journal__mobile-hint').filter({ hasText: /Pages you already wrote|Tap a day to read a written page/i }).locator('visible=true').first().waitFor({ timeout: 20_000 })
  const understand = page.getByRole('button', { name: /I understand/i })
  if (await understand.isVisible().catch(() => false)) {
    await understand.click()
    await page.locator('.haven-modal-layer').waitFor({ state: 'hidden', timeout: 10_000 }).catch(() => null)
  }
  const day = page.getByRole('button', { name: /2026-12-17, entry/i })
  if (await day.isVisible().catch(() => false)) await day.click({ force: true })
  const deleteBtn = page.getByRole('button', { name: /Delete|Remove this page|Remove/i }).first()
  let journal = { skipped: true }
  if (await deleteBtn.isVisible().catch(() => false)) {
    await deleteBtn.click()
    const confirm = page.getByRole('button', { name: /Delete|Confirm|Remove/i }).last()
    if (await confirm.isVisible().catch(() => false)) await confirm.click()
    const errorVisible = await page.getByText(/Could not remove this page/i).first().waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const stillThere = await page.getByRole('button', { name: /2026-12-17, entry/i }).isVisible().catch(() => false)
    journal = { errorVisible, stillThere }
  }
  results.journal = journal
  await page.unroute('**/api/journal/**')

  await page.route('**/api/user/living-profile**', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
    }
    return route.continue()
  })
  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByText(/This is your room/i).waitFor({ timeout: 20_000 })
  const rail = page.locator('.haven-shell__rail')
  if (await rail.isVisible().catch(() => false)) await rail.hover()
  const settings = page.getByRole('button', { name: 'Settings' }).first()
  if (await settings.isVisible().catch(() => false)) await settings.click()
  else {
    await page.getByRole('button', { name: 'Account menu' }).click()
    await page.getByRole('menuitem', { name: 'Settings' }).click()
  }
  await page.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 15_000 })
  const remove = page.getByRole('button', { name: 'Remove' }).first()
  let memory = { skipped: true }
  if (await remove.isVisible().catch(() => false)) {
    const fact = await page.locator('text=You often stay').first().innerText().catch(() => '')
    await remove.click()
    const errorVisible = await page.getByText(/Could not remove that memory. It is still saved/i).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    const stillThere = fact ? await page.getByText(fact).first().isVisible().catch(() => false) : null
    memory = { errorVisible, stillThere, fact }
  }
  results.memory = memory
  await page.unroute('**/api/user/living-profile**')

  await page.goto(`${ORIGIN}/moments`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Moments' }).waitFor({ timeout: 20_000 })
  results.momentsLoaded = true

  await browser.close()
  return { project: name, results }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await run('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await run('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, desktop, mobile }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

#!/usr/bin/env node
/**
 * Remaining P4.4 journeys: Settings, Moments, Chat/Focus, conversation switch.
 * Isolated origin only. Does not send provider-backed chat messages.
 */
const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')

const ORIGIN = process.env.P44_ORIGIN || 'http://127.0.0.1:3222'
const PHASE = process.env.P44_PHASE || 'before'
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'
const OUT = path.join(__dirname, PHASE, 'journeys.json')

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function login(page) {
  await page.goto(`${ORIGIN}/login`, { waitUntil: 'domcontentloaded' })
  await page.getByLabel('Email').fill(EMAIL)
  await page.getByLabel('Password').fill(PASSWORD)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.waitForURL(/\/(chat|dashboard)/, { timeout: 30_000, waitUntil: 'domcontentloaded' })
}

async function paint(page) {
  return page.evaluate(() => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim()
    return {
      url: location.pathname + location.search,
      textLen: text.length,
      sample: text.slice(0, 90),
      branded: Boolean(
        document.querySelector('.haven-shell, .parle-chat-layout, .parle-route-shell, [data-parle-nav-feedback]')
        || /parlé|Settings|Moments|Focus/i.test(text),
      ),
      feedback: Boolean(
        document.querySelector('[data-parle-nav-feedback], .parle-route-shell, .top-progress, [aria-busy="true"]'),
      ),
      blank: text.length < 8,
    }
  })
}

async function timed(page, action) {
  const t0 = Date.now()
  await action()
  await sleep(100)
  const at100 = await paint(page).catch(() => ({ blank: true }))
  await sleep(100)
  const at200 = await paint(page).catch(() => ({ blank: true }))
  return { at100, at200, elapsedMs: Date.now() - t0 }
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  await login(page)

  const settings = await timed(page, async () => {
    await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
    await page.getByText(/This is your room|Good afternoon|Good evening|Good morning/i).first().waitFor({ timeout: 15_000 })
    const rail = page.locator('.haven-shell__rail')
    if (await rail.isVisible().catch(() => false)) await rail.hover()
    const btn = page.getByRole('button', { name: 'Settings' }).first()
    if (await btn.isVisible().catch(() => false)) await btn.click()
    else {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    }
    await page.getByRole('heading', { name: 'Settings' }).waitFor({ timeout: 15_000 })
  })

  const moments = await timed(page, async () => {
    await page.goto(`${ORIGIN}/moments`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Moments' }).waitFor({ timeout: 15_000 })
  })

  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
  await page.locator('textarea, [aria-label="Message"]').first().waitFor({ timeout: 20_000 })
  const focus = await timed(page, async () => {
    const focusBtn = page.getByRole('button', { name: 'Focus' }).first()
    try {
      await focusBtn.waitFor({ state: 'visible', timeout: 3_000 })
      await focusBtn.click({ timeout: 5_000 })
    } catch {
      /* Empty chat hides the Chat/Focus header until a turn exists. */
    }
    await sleep(50)
  })
  const chatBack = await timed(page, async () => {
    const chatBtn = page.getByRole('button', { name: 'Chat', exact: true }).first()
    if (await chatBtn.isVisible().catch(() => false)) await chatBtn.click()
    await sleep(50)
  })

  const created = await page.evaluate(async () => {
    const make = async (title) => {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ modeId: 'cross' }),
      })
      const data = await res.json().catch(() => ({}))
      return { ok: res.ok, id: data?.conversation?.id || null, title }
    }
    return { a: await make('A'), b: await make('B') }
  })

  let conversationSwitch = { skipped: true, reason: 'conversation create failed' }
  if (created.a?.id && created.b?.id) {
    conversationSwitch = await timed(page, async () => {
      await page.goto(`${ORIGIN}/chat?c=${created.a.id}`, { waitUntil: 'domcontentloaded' })
      await page.goto(`${ORIGIN}/chat?c=${created.b.id}`, { waitUntil: 'domcontentloaded' })
    })
    conversationSwitch.ids = { a: created.a.id, b: created.b.id }
  }

  await browser.close()
  return { project: name, settings, moments, focus, chatBack, conversationSwitch, created }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await run('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await run('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, phase: PHASE, desktop, mobile }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({ wrote: OUT }, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

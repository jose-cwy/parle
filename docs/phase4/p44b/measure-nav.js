#!/usr/bin/env node
/**
 * P4.4b production-mode navigation measurements.
 * Classifies each sample as meaningful content, loading indicator, or neither.
 * A branded but empty canvas is not treated as loading feedback.
 * Does not overwrite P4.4 before/after files.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { chromium, devices } = require('@playwright/test')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

const ORIGIN = process.env.P44B_PROD_ORIGIN || 'http://127.0.0.1:3222'
const EMAIL = 'testuser_guest_empty@parle.test'
const OUT = path.join(__dirname, 'measurements', 'nav-next-start.json')
const SHOT = path.join(__dirname, 'browser')

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function cookieLogin(page) {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL])
  await client.end()
  const row = found.rows[0]
  if (!row) throw new Error('missing test user')
  const token = signToken({ id: row.id, email: row.email })
  await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
}

async function classify(page) {
  return page.evaluate(() => {
    const visible = (node) => {
      if (!node) return false
      const style = getComputedStyle(node)
      if (style.display === 'none' || style.visibility === 'hidden' || Number(style.opacity) === 0) return false
      const rect = node.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    }
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim()
    const loadingCopy = /Opening (chat|quotes|past writing|moments|chapters)|Loading/i.test(text)
    const progress = [...document.querySelectorAll('[data-parle-nav-feedback], .top-progress, [role="progressbar"]')].some(visible)
    const shell = [...document.querySelectorAll('.parle-route-shell')].some((node) => visible(node) && /Opening|Loading/i.test(node.innerText || ''))
    const busy = [...document.querySelectorAll('[aria-busy="true"]')].some((node) => visible(node) && ((node.innerText || '').trim().length > 8 || node.querySelector('.parle-route-shell, [data-parle-nav-feedback]')))
    const loadingIndicator = Boolean(progress || shell || loadingCopy || busy)

    const meaningfulNeedles = [
      /Start talking/i,
      /How are you doing/i,
      /This is your room/i,
      /Chapters\./i,
      /Quiet words/i,
      /Opening quotes/i,
      /Pages you already wrote/i,
      /Tap a day to read/i,
      /Opening past writing/i,
      /Opening chat/i,
      /Settings/i,
      /Moments/i,
    ]
    const destinationReady = Boolean(
      [...document.querySelectorAll('button, a, h1, h2, p, textarea')].some((node) => {
        if (!visible(node)) return false
        const label = `${node.innerText || ''} ${node.getAttribute('placeholder') || ''} ${node.getAttribute('aria-label') || ''}`
        return /Start talking|How are you doing|This is your room|Chapters\.|Quiet words|Pages you already wrote|Tap a day to read|or write what's on your mind|Moments/i.test(label)
      }),
    )
    const meaningfulContent = destinationReady || meaningfulNeedles.some((pattern) => pattern.test(text) && text.length > 24)
    const brandedEmpty = Boolean(
      document.querySelector('.haven-shell, .parle-chat-layout, .parler-landing, .parle-route-shell')
      && !meaningfulContent
      && !loadingIndicator,
    )
    let state = 'neither'
    if (meaningfulContent) state = 'meaningful'
    else if (loadingIndicator) state = 'loading'
    return {
      url: location.pathname + location.search,
      textLen: text.length,
      sample: text.slice(0, 120),
      meaningfulContent,
      loadingIndicator,
      brandedEmpty,
      destinationReady,
      state,
    }
  })
}

async function waitReady(page, kind) {
  const started = Date.now()
  const checks = {
    landing: () => page.getByRole('link', { name: /Start talking/i }).filter({ visible: true }).first(),
    chat: () => page.locator('textarea').first(),
    dashboard: () => page.getByText(/This is your room/i).filter({ visible: true }).first(),
    chapters: () => page.getByText(/Chapters\./i).filter({ visible: true }).first(),
    quotes: () => page.getByRole('heading', { name: /Quiet words/i }).filter({ visible: true }).first(),
    journal: () => page.getByText(/Tap a day to read a written page|Pages you already wrote/i).filter({ visible: true }).first(),
    settings: () => page.getByRole('heading', { name: 'Settings' }).first(),
    moments: () => page.getByRole('heading', { name: 'Moments' }).first(),
    focus: () => page.getByRole('button', { name: 'Focus' }).first(),
  }
  try {
    await checks[kind]().waitFor({ state: 'visible', timeout: 20_000 })
    return Date.now() - started
  } catch {
    return null
  }
}

async function sampleNav(page, action, kind) {
  const t0 = Date.now()
  await action()
  await sleep(100)
  const at100 = await classify(page).catch(() => ({ state: 'neither', meaningfulContent: false, loadingIndicator: false }))
  await sleep(100)
  const at200 = await classify(page).catch(() => ({ state: 'neither', meaningfulContent: false, loadingIndicator: false }))
  const interactiveMs = await waitReady(page, kind)
  return {
    kind,
    at100,
    at200,
    interactiveMs: interactiveMs == null ? null : Date.now() - t0,
    neitherAt200: at200.state === 'neither',
  }
}

async function seedConversation(page) {
  return page.evaluate(async () => {
    const created = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ modeId: 'cross' }),
    })
    const data = await created.json()
    return data?.conversation?.id || null
  })
}

async function runProject(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: ORIGIN })
  const page = await context.newPage()
  const samples = []

  samples.push({
    journey: 'landing-cold',
    ...(await sampleNav(page, () => page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' }), 'landing')),
  })
  samples.push({
    journey: 'landing-warm',
    ...(await sampleNav(page, () => page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded' }), 'landing')),
  })
  samples.push({
    journey: 'chat-cold',
    ...(await sampleNav(page, () => page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' }), 'chat')),
  })

  await cookieLogin(page)
  const authed = [
    ['dashboard', '/dashboard'],
    ['chapters', '/chapters'],
    ['quotes', '/quotes'],
    ['journal', '/journal'],
    ['moments', '/moments'],
  ]
  for (const [kind, route] of authed) {
    samples.push({
      journey: `${kind}-cold`,
      ...(await sampleNav(page, () => page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded' }), kind)),
    })
    samples.push({
      journey: `${kind}-warm`,
      ...(await sampleNav(page, () => page.goto(`${ORIGIN}${route}`, { waitUntil: 'domcontentloaded' }), kind)),
    })
  }

  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByText(/This is your room/i).first().waitFor({ timeout: 15_000 })
  const hops = [
    { name: /^Chat$/i, kind: 'chat' },
    { name: /^Chapters$/i, kind: 'chapters' },
    { name: /^Quotes/i, kind: 'quotes' },
    { name: /^Home$/i, kind: 'dashboard' },
  ]
  for (const hop of hops) {
    const link = page.getByRole('link', { name: hop.name }).first()
    samples.push({
      journey: `client-${hop.kind}`,
      ...(await sampleNav(page, async () => {
        if (await link.isVisible().catch(() => false)) await link.click()
        else await page.goto(`${ORIGIN}/${hop.kind === 'dashboard' ? 'dashboard' : hop.kind}`)
      }, hop.kind)),
    })
  }

  await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded' })
  await page.getByText(/This is your room/i).first().waitFor({ timeout: 15_000 })
  const rail = page.locator('.haven-shell__rail')
  samples.push({
    journey: 'settings',
    ...(await sampleNav(page, async () => {
      if (await rail.isVisible().catch(() => false)) await rail.hover()
      const btn = page.getByRole('button', { name: 'Settings' }).first()
      if (await btn.isVisible().catch(() => false)) await btn.click()
      else {
        await page.getByRole('button', { name: 'Account menu' }).click()
        await page.getByRole('menuitem', { name: 'Settings' }).click()
      }
    }, 'settings')),
  })

  const conversationId = await seedConversation(page)
  let focus = { skipped: true, reason: 'conversation create failed' }
  if (conversationId) {
    await page.route(`**/api/conversations/${conversationId}/messages`, async (route) => {
      if (route.request().method() !== 'POST') {
        await route.continue()
        return
      }
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply: 'I am here with you. We can take this one step at a time.',
          conversationId,
        }),
      })
    })
    await page.goto(`${ORIGIN}/chat?c=${conversationId}`, { waitUntil: 'domcontentloaded' })
    await page.locator('textarea').first().waitFor({ timeout: 20_000 })
    await page.locator('textarea').first().fill('Need a quieter view of this conversation.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.getByText(/I am here with you/i).first().waitFor({ timeout: 20_000 })
    const focusBtn = page.getByRole('button', { name: 'Focus' }).first()
    await focusBtn.waitFor({ state: 'visible', timeout: 10_000 })
    focus = {
      conversationId,
      toFocus: await sampleNav(page, () => focusBtn.click(), 'focus'),
      toChat: await sampleNav(page, () => page.getByRole('button', { name: 'Chat', exact: true }).first().click(), 'chat'),
    }
  }

  fs.mkdirSync(SHOT, { recursive: true })
  await page.goto(`${ORIGIN}/journal`, { waitUntil: 'domcontentloaded' })
  await page.screenshot({ path: path.join(SHOT, `${name}-journal.png`) })
  await browser.close()

  const neitherAt200 = samples.filter((row) => row.neitherAt200).map((row) => row.journey)
  return { project: name, samples, focus, neitherAt200 }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await runProject('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await runProject('mobile', { ...devices['Pixel 5'] })
  const out = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    mode: 'next-start',
    note: 'Newly collected P4.4b evidence. P4.4 before/after files are preserved.',
    desktop,
    mobile,
  }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({
    wrote: OUT,
    desktopNeither: desktop.neitherAt200,
    mobileNeither: mobile.neitherAt200,
    desktopLanding: desktop.samples.find((row) => row.journey === 'landing-cold'),
    mobileLanding: mobile.samples.find((row) => row.journey === 'landing-cold'),
    desktopJournal: desktop.samples.find((row) => row.journey === 'journal-cold'),
    mobileJournal: mobile.samples.find((row) => row.journey === 'journal-cold'),
    desktopFocus: desktop.focus,
    mobileFocus: mobile.focus,
  }, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

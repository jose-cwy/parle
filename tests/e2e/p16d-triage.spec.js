const { test, expect, devices } = require('@playwright/test')
const { waitForChatReady, composer } = require('./helpers/chatReady')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3082'
const EMAIL = process.env.TEST_PARLE_EMAIL || 'testuser_a@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

function log(label, payload) {
  process.stderr.write(`P16D ${label} ${JSON.stringify(payload)}\n`)
}

async function attachDiagnostics(page) {
  const consoles = []
  const pageErrors = []
  const failed = []
  const httpErrors = []
  const navigations = []
  const hydration = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) {
      navigations.push({ url: frame.url(), at: Date.now() })
    }
  })
  page.on('console', async (msg) => {
    if (msg.type() !== 'error') return
    const loc = msg.location()
    consoles.push({
      text: String(msg.text() || '').slice(0, 500),
      url: loc.url || '',
      line: loc.lineNumber || 0,
      at: Date.now(),
    })
  })
  page.on('pageerror', (error) => {
    pageErrors.push({
      message: String(error.message || error).slice(0, 500),
      stack: String(error.stack || '').slice(0, 800),
      at: Date.now(),
    })
  })
  page.on('requestfailed', (req) => {
    failed.push({
      url: req.url().split('?')[0],
      method: req.method(),
      resourceType: req.resourceType(),
      error: req.failure()?.errorText || 'failed',
      initiator: req.redirectedFrom()?.url() || '',
      at: Date.now(),
    })
  })
  page.on('response', (res) => {
    if (res.status() >= 400) {
      httpErrors.push({
        url: res.url().split('?')[0],
        status: res.status(),
        method: res.request().method(),
        resourceType: res.request().resourceType(),
        at: Date.now(),
      })
    }
  })
  page.addInitScript(() => {
    window.__parleHydration = { start: Date.now() }
    window.addEventListener('DOMContentLoaded', () => {
      window.__parleHydration.domContentLoaded = Date.now()
    })
    window.addEventListener('load', () => {
      window.__parleHydration.load = Date.now()
    })
  })
  return {
    consoles,
    pageErrors,
    failed,
    httpErrors,
    navigations,
    hydration,
    async timings() {
      return page.evaluate(() => {
        const nav = performance.getEntriesByType('navigation')[0]
        const resources = performance.getEntriesByType('resource').map((row) => ({
          name: String(row.name || '').split('?')[0].replace(/^https?:\/\/[^/]+/, ''),
          duration: Math.round(row.duration),
          transferSize: row.transferSize || 0,
          initiatorType: row.initiatorType,
        }))
        return {
          hydration: window.__parleHydration || null,
          navigation: nav
            ? {
                type: nav.type,
                startTime: Math.round(nav.startTime),
                domContentLoaded: Math.round(nav.domContentLoadedEventEnd),
                load: Math.round(nav.loadEventEnd),
                responseEnd: Math.round(nav.responseEnd),
                domInteractive: Math.round(nav.domInteractive),
                transferSize: nav.transferSize || 0,
              }
            : null,
          resources: resources.filter((row) =>
            /\/(_next|api\/auth\/me|api\/conversations|api\/chat\/guest-usage|chat)/.test(row.name),
          ),
        }
      })
    },
  }
}

async function composerUsableMs(page) {
  const t0 = Date.now()
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  const dcl = Date.now() - t0
  await page.waitForFunction(
    () => {
      const field = [...document.querySelectorAll('textarea')].find((node) =>
        /or write what's on your mind/i.test(node.getAttribute('placeholder') || ''),
      )
      if (!field || field.disabled) return false
      const rect = field.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    },
    { timeout: 30_000 },
  )
  const usable = Date.now() - t0
  return { dcl, usable, playwrightReady: usable }
}

test.describe('P1.6-D first-load diagnostics', () => {
  test('capture console, failed requests, and hydration in a fresh context', async ({ page, browser }) => {
    test.setTimeout(90_000)
    const diag = await attachDiagnostics(page)
    const started = Date.now()
    const times = await composerUsableMs(page)
    await waitForChatReady(page)
    const timings = await diag.timings()
    const hook = await page.evaluate(() => Boolean(window.__parleGuestLocalStore || window.__PARLE_V2_STUB))
    log('first_load', {
      playwrightUsableMs: times.usable,
      dclMs: times.dcl,
      hook,
      consoles: diag.consoles,
      pageErrors: diag.pageErrors,
      requestfailed: diag.failed,
      httpErrors: diag.httpErrors,
      navigations: diag.navigations,
      timings,
      elapsedMs: Date.now() - started,
    })
    expect(hook).toBe(false)
    await expect(composer(page)).toBeEnabled()

    const fresh = await browser.newContext()
    const page2 = await fresh.newPage()
    const diag2 = await attachDiagnostics(page2)
    await composerUsableMs(page2)
    await waitForChatReady(page2)
    log('first_load_fresh_context', {
      consoles: diag2.consoles,
      pageErrors: diag2.pageErrors,
      requestfailed: diag2.failed,
      httpErrors: diag2.httpErrors,
    })
    await fresh.close()
  })
})

test.describe('P1.6-D composer readiness', () => {
  test('five desktop loads after warmup', async ({ page }) => {
    test.setTimeout(120_000)
    const samples = []
    for (let i = 0; i < 5; i += 1) {
      const times = await composerUsableMs(page)
      samples.push(times.usable)
    }
    log('composer_desktop_ms', samples)
    const warm = samples.slice(1)
    expect(Math.min(...warm)).toBeLessThan(8000)
  })

  test('mobile Pixel 5 composer samples', async ({ page }) => {
    test.setTimeout(90_000)
    await page.setViewportSize(devices['Pixel 5'].viewport)
    const samples = []
    for (let i = 0; i < 3; i += 1) {
      const times = await composerUsableMs(page)
      samples.push(times.usable)
    }
    log('composer_pixel5_ms', samples)
    expect(Math.min(...samples.slice(1))).toBeLessThan(8000)
  })
})

test.describe('P1.6-D first-token stages', () => {
  test('guest stream headers vs first SSE token', async ({ page }) => {
    test.setTimeout(120_000)
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    const field = composer(page)
    const marker = `p16d-guest-${Date.now()}`
    await field.fill(`One short sentence. ${marker}`)
    const t0 = Date.now()
    const headerWait = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().includes('/api/chat/guest-send'),
      { timeout: 60_000 },
    )
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const headerRes = await headerWait
    const headerMs = Date.now() - t0
    const thinkMs = Number(headerRes.headers()['x-parle-think-ms'] || 0)
    const prestreamMs = Number(headerRes.headers()['x-parle-prestream-ms'] || 0)
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 90_000 })
    const generationMs = Date.now() - t0
    log('guest_ttfb_stages', {
      headerMs,
      thinkMs,
      prestreamMs,
      generationMs,
      status: headerRes.status(),
    })
    expect(headerRes.ok()).toBe(true)
  })

  test('authenticated stream headers vs first SSE token', async ({ page }) => {
    test.setTimeout(120_000)
    const token = process.env.TEST_PARLE_SESSION_A
    expect(token).toBeTruthy()
    await page.context().addCookies([{ name: 'hs_session', value: token, url: BASE }])
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    const field = composer(page)
    const marker = `p16d-auth-${Date.now()}`
    await field.fill(`One short sentence. ${marker}`)
    const t0 = Date.now()
    const headerWait = page.waitForResponse(
      (res) =>
        res.request().method() === 'POST' && /\/api\/conversations\/.+\/messages/.test(res.url()),
      { timeout: 60_000 },
    )
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const headerRes = await headerWait
    const headerMs = Date.now() - t0
    const thinkMs = Number(headerRes.headers()['x-parle-think-ms'] || 0)
    const prestreamMs = Number(headerRes.headers()['x-parle-prestream-ms'] || 0)
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 90_000 })
    const generationMs = Date.now() - t0
    log('auth_ttfb_stages', {
      headerMs,
      thinkMs,
      prestreamMs,
      generationMs,
      status: headerRes.status(),
    })
    expect(headerRes.ok()).toBe(true)
  })
})

test.describe('P1.6-D real login', () => {
  test('email and password through the public login UI', async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto(`${BASE}/login`, { waitUntil: 'domcontentloaded' })
    await page.locator('input[type="email"]').waitFor({ timeout: 20_000 })
    await page.locator('input[type="email"]').fill(EMAIL)
    await page.locator('input[type="password"]').fill(PASSWORD)
    const loginRes = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().includes('/api/auth/login'),
      { timeout: 20_000 },
    )
    await page.getByRole('button', { name: /^log in$/i }).click()
    const res = await loginRes
    log('real_login', { status: res.status(), url: page.url() })
    expect(res.ok(), `login status ${res.status()}`).toBe(true)
    await page.waitForURL(/\/(chat|dashboard|home|welcome)/, { timeout: 20_000 })
    const cookie = (await page.context().cookies()).find((row) => row.name === 'hs_session')
    expect(cookie?.value).toBeTruthy()
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    const listed = await page.evaluate(async () => {
      const res = await fetch('/api/conversations', { credentials: 'include' })
      return { status: res.status, ok: res.ok, body: await res.json().catch(() => null) }
    })
    expect(listed.ok).toBe(true)
    expect(Array.isArray(listed.body?.conversations)).toBe(true)
    log('real_login_history', { count: (listed.body.conversations || []).length })
  })
})

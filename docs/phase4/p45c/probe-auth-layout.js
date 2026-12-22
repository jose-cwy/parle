const { chromium, devices } = require('@playwright/test')

async function mock(page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: 'u1',
          email: 'founder@parle.test',
          preferred_name: 'Founder',
          preferred_name_source: 'settings',
          emailVerified: true,
        },
      }),
    }),
  )
  await page.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ui: false, writes: false, generationReadOnly: false }),
    }),
  )
  await page.route('**/api/conversations/legacy', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
    }),
  )
  await page.route('**/api/conversations', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversations: [] }) }),
  )
}

async function inspect(page) {
  return page.evaluate(() => {
    const layouts = [...document.querySelectorAll('.parle-chat-layout--canvas')].map((el) => {
      const rect = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        display: cs.display,
        visibility: cs.visibility,
        opacity: cs.opacity,
      }
    })
    const opens = [...document.querySelectorAll('button')].filter((el) =>
      /open sidebar|open chat menu/i.test(el.getAttribute('aria-label') || ''),
    ).map((el) => {
      const rect = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        label: el.getAttribute('aria-label'),
        w: Math.round(rect.width),
        h: Math.round(rect.height),
        display: cs.display,
        visibility: cs.visibility,
      }
    })
    return { layouts, opens, title: document.title }
  })
}

async function once(browser, label, contextOptions) {
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  await mock(page)
  const t0 = Date.now()
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded', timeout: 45_000 })
  const gotoMs = Date.now() - t0
  await page.waitForTimeout(1500)
  const info = await inspect(page)
  const layoutVisible = await page.locator('.parle-chat-layout--canvas').first().isVisible().catch(() => false)
  const openVisible = await page.getByRole('button', { name: /open sidebar|open chat menu/i }).first().isVisible().catch(() => false)
  console.log(JSON.stringify({ label, gotoMs, layoutVisible, openVisible, ...info }))
  await context.close()
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  for (let i = 1; i <= 3; i += 1) {
    await once(browser, `chromium-${i}`, {
      ...devices['Desktop Chrome'],
      channel: undefined,
      storageState: { cookies: [], origins: [] },
    })
    await once(browser, `mobile-${i}`, {
      ...devices['Pixel 5'],
      channel: undefined,
      storageState: { cookies: [], origins: [] },
    })
  }
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

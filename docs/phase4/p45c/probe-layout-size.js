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

async function dump(page) {
  return page.evaluate(() => {
    const layout = document.querySelector('.parle-chat-layout--canvas')
    const btn = [...document.querySelectorAll('button')].find((el) => el.getAttribute('aria-label') === 'Open sidebar')
    const layoutCs = layout ? getComputedStyle(layout) : null
    const btnRect = btn ? btn.getBoundingClientRect() : null
    const layoutRect = layout ? layout.getBoundingClientRect() : null
    return {
      ready: document.readyState,
      sheets: [...document.styleSheets].map((sheet) => sheet.href || 'inline').slice(0, 8),
      sheetCount: document.styleSheets.length,
      mobileMq: window.matchMedia('(max-width: 767px)').matches,
      layout: layoutRect
        ? {
            w: Math.round(layoutRect.width),
            h: Math.round(layoutRect.height),
            display: layoutCs.display,
            height: layoutCs.height,
          }
        : null,
      btn: btnRect ? { w: Math.round(btnRect.width), h: Math.round(btnRect.height) } : null,
      portal: Boolean(document.querySelector('nextjs-portal')),
    }
  })
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  for (let i = 1; i <= 6; i += 1) {
    const context = await browser.newContext({ ...devices['Pixel 5'], storageState: { cookies: [], origins: [] } })
    const page = await context.newPage()
    const failed = []
    page.on('requestfailed', (req) => failed.push({ url: req.url().slice(-80), err: req.failure()?.errorText }))
    await mock(page)
    await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded', timeout: 45_000 })
    const t0 = Date.now()
    let last = null
    while (Date.now() - t0 < 8_000) {
      last = await dump(page)
      if (last.layout && last.layout.h > 0 && last.btn && last.btn.h > 0) break
      await page.waitForTimeout(250)
    }
    console.log(JSON.stringify({ run: i, ms: Date.now() - t0, last, failed: failed.slice(0, 8) }))
    await context.close()
  }
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

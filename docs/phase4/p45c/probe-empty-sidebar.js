const { chromium, devices } = require('@playwright/test')

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...devices['Pixel 5'] })
  const page = await context.newPage()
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
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4000)
  const info = await page.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')].filter((el) =>
      /open sidebar|open chat menu/i.test(el.getAttribute('aria-label') || ''),
    )
    return {
      header: Boolean(document.querySelector('.parle-canvas-header')),
      toolbar: Boolean(document.querySelector('.parle-chat-mobile-toolbar')),
      buttons: buttons.map((el) => {
        const rect = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        return {
          label: el.getAttribute('aria-label'),
          className: el.className,
          display: cs.display,
          visibility: cs.visibility,
          w: rect.width,
          h: rect.height,
          top: rect.top,
        }
      }),
    }
  })
  console.log(JSON.stringify(info, null, 2))
  await page.screenshot({ path: 'docs/phase4/p45c/after/debug-empty-auth.png' })
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

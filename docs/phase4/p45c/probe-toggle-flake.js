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
    const buttons = [...document.querySelectorAll('button')].filter((el) =>
      /open sidebar|open chat menu/i.test(el.getAttribute('aria-label') || ''),
    )
    return {
      viewport: { w: window.innerWidth, h: window.innerHeight },
      header: Boolean(document.querySelector('.parle-canvas-header')),
      toolbar: Boolean(document.querySelector('.parle-chat-mobile-toolbar')),
      toolbarDisplay: document.querySelector('.parle-chat-mobile-toolbar')
        ? getComputedStyle(document.querySelector('.parle-chat-mobile-toolbar')).display
        : null,
      buttons: buttons.map((el) => {
        const rect = el.getBoundingClientRect()
        const cs = getComputedStyle(el)
        const topEl = document.elementFromPoint(rect.left + Math.max(rect.width, 1) / 2, rect.top + Math.max(rect.height, 1) / 2)
        return {
          label: el.getAttribute('aria-label'),
          className: el.className,
          w: Math.round(rect.width),
          h: Math.round(rect.height),
          top: Math.round(rect.top),
          display: cs.display,
          visibility: cs.visibility,
          opacity: cs.opacity,
          coveredBy: topEl ? `${topEl.tagName}.${String(topEl.className).slice(0, 60)}` : null,
        }
      }),
    }
  })
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  for (let i = 1; i <= 8; i += 1) {
    const context = await browser.newContext({
      ...devices['Pixel 5'],
      storageState: { cookies: [], origins: [] },
    })
    const page = await context.newPage()
    await mock(page)
    const t0 = Date.now()
    await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded', timeout: 45_000 })
    const samples = []
    for (let s = 0; s < 24; s += 1) {
      const info = await inspect(page)
      const visible = await page.getByRole('button', { name: /open sidebar|open chat menu/i }).first().isVisible().catch(() => false)
      samples.push({ ms: Date.now() - t0, visible, ...info })
      if (visible && s > 4) break
      await page.waitForTimeout(250)
    }
    const last = samples[samples.length - 1]
    const everVisible = samples.some((row) => row.visible)
    console.log(JSON.stringify({ run: i, everVisible, lastVisible: last.visible, samples: samples.filter((row) => !row.visible).slice(0, 6), final: last }))
    await context.close()
  }
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

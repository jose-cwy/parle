const { chromium } = require('@playwright/test')

async function mockAuth(page) {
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

async function main() {
  const origin = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3220'
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await desktop.newPage()
  await mockAuth(page)
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(4000)
  const desktopInfo = await page.evaluate(() => {
    const layout = document.querySelector('.parle-chat-layout--canvas')
    const rect = layout ? layout.getBoundingClientRect() : null
    return {
      layout: Boolean(layout),
      className: layout ? layout.className : null,
      rect,
      visible: layout ? Boolean(rect.width && rect.height) : false,
      display: layout ? getComputedStyle(layout).display : null,
      visibility: layout ? getComputedStyle(layout).visibility : null,
    }
  })
  console.log('desktop', JSON.stringify(desktopInfo))
  await desktop.close()

  const mobile = await browser.newContext({ viewport: { width: 393, height: 851 }, isMobile: true, hasTouch: true })
  const mpage = await mobile.newPage()
  await mpage.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: { id: 'u1', email: 'founder@parle.test', preferred_name: 'Founder' } }),
    }),
  )
  await mpage.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ui: false, writes: true, generationReadOnly: false }),
    }),
  )
  await mpage.route('**/api/conversations/legacy', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
    }),
  )
  await mpage.route('**/api/conversations**', (route) => {
    const url = route.request().url()
    if (url.includes('c-fail')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversation: { id: 'c-fail', title: 'A saved talk', mode_id: 'emotional' },
          messages: [
            { id: 'm1', role: 'user', text: 'hi', created_at: Date.now() },
            { id: 'm2', role: 'assistant', text: 'hello', created_at: Date.now() },
          ],
        }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        conversations: [{ id: 'c-fail', title: 'A saved talk', updatedAt: Date.now(), messageCount: 4 }],
      }),
    })
  })
  await mpage.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded' })
  await mpage.waitForTimeout(4000)
  const mobileInfo = await mpage.evaluate(() => {
    const buttons = [...document.querySelectorAll('button')].filter((el) =>
      /open sidebar|open chat menu/i.test(el.getAttribute('aria-label') || ''),
    )
    return buttons.map((el) => {
      const rect = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        label: el.getAttribute('aria-label'),
        className: el.className,
        display: cs.display,
        visibility: cs.visibility,
        rect: { w: rect.width, h: rect.height, top: rect.top },
      }
    })
  })
  console.log('mobileButtons', JSON.stringify(mobileInfo, null, 2))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

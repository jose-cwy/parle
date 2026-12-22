const { chromium, devices } = require('@playwright/test')

async function mock(page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: { id: 'u1', email: 'founder@parle.test', preferred_name: 'Founder' } }),
    }),
  )
  await page.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ ui: false, writes: true, generationReadOnly: false }),
    }),
  )
  await page.route('**/api/conversations/legacy', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
    }),
  )
  await page.route('**/api/moments/count**', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ count: 0 }) }),
  )
  await page.route('**/api/conversations**', (route) => {
    const url = route.request().url()
    if (url.includes('/legacy')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
      })
    }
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
}

async function inspect(label, context) {
  const page = await context.newPage()
  await mock(page)
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded' })
  await page.waitForTimeout(5000)
  const info = await page.evaluate(() => {
    const hello = [...document.querySelectorAll('*')].some((el) => (el.textContent || '').trim() === 'hello')
    const saved = [...document.querySelectorAll('button')].filter((el) => /A saved talk/.test(el.textContent || '')).map((el) => ({
      text: (el.textContent || '').trim().slice(0, 40),
      visible: Boolean(el.getBoundingClientRect().width && el.getBoundingClientRect().height),
    }))
    const open = [...document.querySelectorAll('button')].filter((el) => /open sidebar/i.test(el.getAttribute('aria-label') || '')).map((el) => {
      const rect = el.getBoundingClientRect()
      const topEl = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2)
      return {
        w: rect.width,
        h: rect.height,
        top: rect.top,
        coveredBy: topEl ? `${topEl.tagName}.${topEl.className}` : null,
      }
    })
    return {
      hello,
      saved,
      open,
      verify: Boolean(document.body.innerText.includes('Confirm this email')),
      title: document.querySelector('.parle-canvas-header__title')?.textContent || null,
    }
  })
  console.log(label, JSON.stringify(info, null, 2))
  await context.close()
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  await inspect('chromium', await browser.newContext({ viewport: { width: 1280, height: 720 } }))
  await inspect('mobile', await browser.newContext({ ...devices['Pixel 5'], channel: undefined }))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

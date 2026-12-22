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

async function sample(page) {
  const hello = page.getByText('hello').first()
  const saved = page.getByRole('button', { name: 'A saved talk', exact: true })
  const open = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
  const savedBox = (await saved.count()) ? await saved.first().boundingBox().catch(() => null) : null
  let savedHit = null
  if (savedBox) {
    savedHit = await page.evaluate(({ x, y }) => {
      const el = document.elementFromPoint(x, y)
      return el ? `${el.tagName}:${(el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40)}` : null
    }, { x: savedBox.x + savedBox.width / 2, y: savedBox.y + savedBox.height / 2 })
  }
  return {
    helloVisible: await hello.isVisible().catch(() => false),
    helloCount: await page.getByText('hello').count(),
    savedCount: await saved.count(),
    savedVisible: (await saved.count()) ? await saved.first().isVisible().catch(() => false) : false,
    savedHit,
    openVisible: await open.isVisible().catch(() => false),
    verify: await page.getByText('Confirm this email is yours').isVisible().catch(() => false),
    title: await page.locator('.parle-canvas-header__title').textContent().catch(() => null),
  }
}

async function run(label, context) {
  const page = await context.newPage()
  await mock(page)
  const t0 = Date.now()
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded' })
  const samples = []
  for (let i = 0; i < 16; i += 1) {
    samples.push({ ms: Date.now() - t0, ...(await sample(page)) })
    await page.waitForTimeout(500)
  }
  console.log(label)
  for (const row of samples) console.log(JSON.stringify(row))
  await context.close()
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  await run('chromium', await browser.newContext({
    viewport: { width: 1280, height: 720 },
    storageState: { cookies: [], origins: [] },
  }))
  await run('mobile', await browser.newContext({
    ...devices['Pixel 5'],
    channel: undefined,
    storageState: { cookies: [], origins: [] },
  }))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

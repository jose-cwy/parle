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
    const method = route.request().method()
    if (url.includes('/legacy')) {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
      })
    }
    if (url.includes('c-fail') && method === 'PATCH') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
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

async function run(label, context) {
  const page = await context.newPage()
  await mock(page)
  const started = Date.now()
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded' })
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  let dismissed = false
  try {
    await gotIt.waitFor({ timeout: 6000 })
    await gotIt.click()
    dismissed = true
  } catch {
    dismissed = false
  }
  const hello = page.getByText('hello').first()
  const helloVisible = await hello.isVisible().catch(() => false)
  const helloCount = await page.getByText('hello').count()
  const openCount = await page.getByRole('button', { name: /open sidebar|open chat menu/i }).count()
  const openVisible = await page.getByRole('button', { name: /open sidebar|open chat menu/i }).first().isVisible().catch(() => false)
  const saved = page.getByRole('button', { name: 'A saved talk', exact: true })
  const savedCount = await saved.count()
  const savedVisible = savedCount ? await saved.first().isVisible().catch(() => false) : false
  console.log(JSON.stringify({
    label,
    ms: Date.now() - started,
    dismissed,
    helloVisible,
    helloCount,
    openCount,
    openVisible,
    savedCount,
    savedVisible,
    verify: await page.getByText('Confirm this email is yours').isVisible().catch(() => false),
  }))
  await context.close()
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  await run('chromium', await browser.newContext({ viewport: { width: 1280, height: 720 } }))
  await run('mobile', await browser.newContext({ ...devices['Pixel 5'] }))
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

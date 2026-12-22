const { chromium, devices, expect } = require('@playwright/test')

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 6_000 })
    await gotIt.click()
    return 'clicked'
  } catch {
    return 'absent'
  }
}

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

async function run(label, context, mobile) {
  const page = await context.newPage()
  const marks = []
  const mark = (name) => marks.push({ name, ms: Date.now() - t0 })
  await mock(page)
  const t0 = Date.now()
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded', timeout: 45_000 })
  mark('goto')
  mark(`tips:${await dismissTips(page)}`)
  if (mobile) {
    const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    const visible = await toggle.isVisible().catch(() => false)
    mark(`toggleVisible:${visible}`)
    await expect(toggle).toBeVisible({ timeout: 15_000 })
    mark('toggleExpect')
  }
  const layout = page.locator('.parle-chat-layout--canvas')
  mark(`layoutCount:${await layout.count()}`)
  mark(`layoutVisible:${await layout.first().isVisible().catch(() => false)}`)
  await expect(layout).toBeVisible({ timeout: 20_000 })
  mark('layoutExpect')
  console.log(JSON.stringify({ label, marks }))
  await context.close()
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  await run('chromium', await browser.newContext({ ...devices['Desktop Chrome'], storageState: { cookies: [], origins: [] } }), false)
  await run('mobile', await browser.newContext({ ...devices['Pixel 5'], storageState: { cookies: [], origins: [] } }), true)
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

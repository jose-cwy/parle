const { test, expect } = require('@playwright/test')

test.use({ storageState: { cookies: [], origins: [] } })
test.setTimeout(45_000)

async function dump(page, label) {
  const info = await page.evaluate(() => {
    const layout = document.querySelector('.parle-chat-layout--canvas')
    const layoutRect = layout ? layout.getBoundingClientRect() : null
    const buttons = [...document.querySelectorAll('button')].filter((el) =>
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
    return {
      url: location.href,
      viewport: { w: window.innerWidth, h: window.innerHeight },
      layout: layoutRect ? { w: Math.round(layoutRect.width), h: Math.round(layoutRect.height) } : null,
      buttons,
      sheets: document.styleSheets.length,
    }
  }).catch((error) => ({ error: String(error) }))
  console.log(label, JSON.stringify(info))
}

test('auth canvas flake dump', async ({ page }) => {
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
  await page.goto('/chat', { waitUntil: 'domcontentloaded' })
  await dump(page, 'after-goto')
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 6_000 })
    await gotIt.click()
  } catch {
    /* already accepted */
  }
  await dump(page, 'after-tips')
  if ((page.viewportSize()?.width || 1200) < 768) {
    const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    const started = Date.now()
    while (Date.now() - started < 15_000) {
      if (await toggle.isVisible().catch(() => false)) break
      await dump(page, `waiting-toggle-${Date.now() - started}`)
      await page.waitForTimeout(500)
    }
    await expect(toggle).toBeVisible({ timeout: 15_000 })
    await toggle.click()
  }
  await expect(page.locator('.parle-chat-layout--canvas')).toBeVisible({ timeout: 20_000 })
  await dump(page, 'done')
})

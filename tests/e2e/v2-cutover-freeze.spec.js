const { test, expect } = require('@playwright/test')

const EMAIL = process.env.TEST_PARLE_EMAIL || 'testuser_a@parle.test'

function composer(page) {
  return page.getByPlaceholder(/say what's on your mind/i).filter({ visible: true }).first()
}

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
}

async function setStub(page, kind) {
  await page.evaluate((value) => {
    window.__PARLE_V2_STUB = value
  }, kind)
}

async function login(page) {
  const token = process.env.TEST_PARLE_SESSION_A
  const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3082'
  await page.goto('/chat')
  await page.context().addCookies([{ name: 'hs_session', value: token, url: base }])
  await page.goto('/chat')
}

test.describe('Cutover freeze with V2 writes on', () => {
  test('authenticated V2 composer stays enabled while legacy Send is frozen', async ({ page }) => {
    test.setTimeout(90_000)
    expect(process.env.TEST_PARLE_SESSION_A, 'session A').toBeTruthy()
    await login(page)
    const status = await page.request.get('/api/chat/v2-status')
    expect(status.ok()).toBe(true)
    const body = await status.json()
    expect(body.ui, 'v2 ui').toBe(true)
    expect(body.writes, 'v2 writes').toBe(true)
    expect(body.frozen, 'legacy frozen').toBe(true)
    expect(body.writableLegacy).toBe(false)

    await expect(composer(page)).toBeEnabled({ timeout: 20_000 })
    await setStub(page, 'ok')
    const draft = `keep draft ${Date.now()}`
    await composer(page).fill(draft)
    await expect(composer(page)).toHaveValue(draft)

    const legacy = await page.evaluate(async () => {
      const res = await fetch('/api/chat/send', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: 'stale-tab-legacy-must-block', modeId: 'cross' }),
      })
      const body = await res.json().catch(() => ({}))
      return { status: res.status, error: body.error }
    })
    expect(legacy.status).toBe(503)
    expect(legacy.error).toBe('history_save_in_progress')
    await expect(composer(page)).toHaveValue(draft)
    await expect(sendButton(page)).toBeEnabled()
  })

  test('guest Send still works while freeze is on', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/chat')
    await expect(composer(page)).toBeVisible({ timeout: 20_000 })
    await composer(page).fill('i just want to disappear')
    const guestSend = page.waitForResponse(
      (res) => res.url().includes('/api/chat/guest-send') && res.request().method() === 'POST',
      { timeout: 30_000 },
    )
    await sendButton(page).click()
    const guest = await guestSend
    expect(guest.status()).toBe(200)
  })
})

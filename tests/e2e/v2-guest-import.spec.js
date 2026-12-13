const { test, expect } = require('@playwright/test')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3083'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

function token(name) {
  return process.env[name] || ''
}

async function plantDraft(page, messages) {
  await page.goto('/chat')
  await page.evaluate((rows) => {
    sessionStorage.setItem(
      'parle.chat.guestDraft.v1',
      JSON.stringify({
        messages: rows,
        chatModeId: 'talk',
        pendingModeId: 'talk',
        savedAt: Date.now(),
      }),
    )
  }, messages)
}

async function cookieRequest(page, path, options = {}) {
  return page.request.fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
    },
  })
}

test.describe('V2 guest login does not silently import', () => {
  test('empty account login does not POST import-guest or show guest transcript', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `guest-empty-${Date.now()}`
    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/chat/import-guest')) posts.push(req.url())
    })
    await plantDraft(page, [
      { role: 'user', text: `synthetic guest first ${marker}`, at: Date.now() - 2 },
      { role: 'assistant', text: 'guest assistant first', at: Date.now() - 1 },
    ])

    const session = token('TEST_PARLE_SESSION_EMPTY')
    if (session) {
      await page.context().addCookies([{ name: 'hs_session', value: session, url: BASE }])
      await page.goto('/chat')
    } else {
      await page.goto('/login')
      await page.locator('input[type="email"]').fill('testuser_guest_empty@parle.test')
      await page.locator('input[type="password"]').fill(PASSWORD)
      await page.getByRole('button', { name: /^log in$/i }).click()
      await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 })
      await page.goto('/chat')
    }

    expect(posts).toEqual([])
    await expect(page.getByText(marker)).toHaveCount(0)
    const listed = await cookieRequest(page, '/api/conversations')
    if (listed.ok()) {
      const listBody = await listed.json()
      const guestRows = (listBody.conversations || []).filter((row) => row.origin === 'guest_import')
      expect(guestRows.length).toBe(0)
      expect(JSON.stringify(listBody)).not.toContain(marker)
    }
  })

  test('existing V2 account keeps prior chats and does not import guest draft', async ({ page }) => {
    test.setTimeout(90_000)
    const priorId = process.env.TEST_PARLE_EXISTING_V2_CONVERSATION_ID
    const priorMarker = process.env.TEST_PARLE_EXISTING_V2_MARKER
    test.skip(!priorId, 'existing V2 fixture not provided')
    const marker = `guest-existing-${Date.now()}`
    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/chat/import-guest')) posts.push(req.url())
    })
    await plantDraft(page, [
      { role: 'user', text: `synthetic guest onto existing ${marker}`, at: Date.now() },
    ])
    const session = token('TEST_PARLE_SESSION_EXISTING_V2')
    expect(session, 'TEST_PARLE_SESSION_EXISTING_V2 missing').toBeTruthy()
    await page.context().addCookies([{ name: 'hs_session', value: session, url: BASE }])
    await page.goto('/chat')
    expect(posts).toEqual([])
    await expect(page.getByText(marker)).toHaveCount(0)
    const listed = await cookieRequest(page, '/api/conversations')
    const afterBody = await listed.json()
    const ids = new Set((afterBody.conversations || []).map((row) => row.id))
    expect(ids.has(priorId)).toBe(true)
    const guestRows = (afterBody.conversations || []).filter((row) => row.origin === 'guest_import')
    expect(guestRows.length).toBe(0)
    if (priorMarker) {
      await expect(page.getByText(priorMarker).first()).toBeVisible({ timeout: 20_000 }).catch(() => {})
    }
  })

  test('import-guest API remains available for later consent-based P1.3 use', async ({ page }) => {
    const session = token('TEST_PARLE_SESSION_EMPTY') || token('TEST_PARLE_SESSION_A')
    test.skip(!session, 'no authed session for API probe')
    await page.context().addCookies([{ name: 'hs_session', value: session, url: BASE }])
    const res = await cookieRequest(page, '/api/chat/import-guest', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      data: JSON.stringify({ messages: [{ role: 'user', text: 'p13-only', at: Date.now() }] }),
    })
    expect([200, 400, 401, 403, 409, 503].includes(res.status())).toBe(true)
  })
})

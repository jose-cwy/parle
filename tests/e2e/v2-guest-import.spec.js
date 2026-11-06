const { test, expect } = require('@playwright/test')

const EMPTY_EMAIL = 'testuser_guest_empty@parle.test'
const EXISTING_EMAIL = process.env.TEST_PARLE_EMAIL || 'testuser_a@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

function composer(page) {
  return page.getByPlaceholder(/say what's on your mind/i).filter({ visible: true }).first()
}

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
}

function sessionTokenFor(email) {
  if (email === EMPTY_EMAIL) return process.env.TEST_PARLE_SESSION_GUEST_EMPTY
  return process.env.TEST_PARLE_SESSION_A
}

async function loginWithDraft(page, email) {
  const token = sessionTokenFor(email)
  const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3082'
  const imported = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().includes('/api/chat/import-guest'),
    { timeout: 30_000 },
  )
  if (token) {
    await page.context().addCookies([{ name: 'hs_session', value: token, url: base }])
    await page.goto('/chat')
  } else {
    await page.goto('/login')
    await page.locator('input[type="email"]').fill(email)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: /^log in$/i }).click()
    await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 })
    await page.goto('/chat')
  }
  return imported
}

test.describe('V2 guest import persistence', () => {
  test('empty account persists guest turns as a V2 conversation', async ({ page }) => {
    test.setTimeout(120_000)
    const marker = `guest-empty-${Date.now()}`
    const second = `guest-empty-2-${Date.now()}`
    await page.goto('/chat')
    await composer(page).fill(`synthetic guest first ${marker}`)
    const guestSend = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().includes('/api/chat/guest-send'),
      { timeout: 45_000 },
    ).catch(() => null)
    await sendButton(page).click()
    await guestSend
    await expect(page.getByText(marker)).toBeVisible({ timeout: 45_000 })
    await composer(page).fill(`synthetic guest second ${second}`)
    const guestSend2 = page.waitForResponse(
      (res) => res.request().method() === 'POST' && res.url().includes('/api/chat/guest-send'),
      { timeout: 45_000 },
    ).catch(() => null)
    await sendButton(page).click()
    await guestSend2
    await expect(page.getByText(second)).toBeVisible({ timeout: 45_000 })

    const importRes = await loginWithDraft(page, EMPTY_EMAIL)
    expect(importRes.ok()).toBe(true)
    const imported = await importRes.json()
    expect(imported.ok).toBe(true)
    expect(imported.conversationId).toBeTruthy()
    expect(imported.origin).toBe('guest_import')

    const listed = await page.request.get('/api/conversations')
    expect(listed.ok()).toBe(true)
    const listBody = await listed.json()
    const guestRow = (listBody.conversations || []).find((row) => row.id === imported.conversationId)
    expect(guestRow, 'imported conversation missing from list').toBeTruthy()
    expect(guestRow.origin).toBe('guest_import')

    const detail = await page.request.get(`/api/conversations/${imported.conversationId}`)
    expect(detail.ok()).toBe(true)
    const detailBody = await detail.json()
    const texts = (detailBody.messages || []).map((row) => String(row.text || ''))
    expect(texts.some((text) => text.includes(marker))).toBe(true)
    expect(texts.some((text) => text.includes(second))).toBe(true)
    const firstIdx = texts.findIndex((text) => text.includes(marker))
    const secondIdx = texts.findIndex((text) => text.includes(second))
    expect(firstIdx).toBeGreaterThanOrEqual(0)
    expect(secondIdx).toBeGreaterThan(firstIdx)

    await page.goto(`/chat?c=${imported.conversationId}`)
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(second).first()).toBeVisible({ timeout: 20_000 })
    const cleared = await page.evaluate(() => sessionStorage.getItem('parle.chat.guestDraft.v1'))
    expect(cleared).toBeFalsy()
    await page.reload()
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(second).first()).toBeVisible({ timeout: 20_000 })

    const retry = await page.request.post('/api/chat/import-guest', {
      data: {
        messages: [
          { role: 'user', text: `synthetic guest first ${marker}`, at: Date.now() - 2 },
          { role: 'user', text: `synthetic guest second ${second}`, at: Date.now() - 1 },
        ],
      },
    })
    expect(retry.ok()).toBe(true)
    const retryBody = await retry.json()
    expect(retryBody.conversationId).toBe(imported.conversationId)
  })

  test('existing V2 account keeps prior chats and still imports a separate guest conversation', async ({ page }) => {
    test.setTimeout(90_000)
    const prior = `existing-keep-${Date.now()}`
    const token = process.env.TEST_PARLE_SESSION_A
    const base = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3082'
    if (token) {
      await page.context().addCookies([{ name: 'hs_session', value: token, url: base }])
    }
    await page.goto('/chat')
    await page.locator('button.parle-chat-sidebar__new-chat').click()
    await composer(page).fill(`keep this existing thread ${prior}`)
    const posted = page.waitForResponse(
      (res) =>
        res.request().method() === 'POST' &&
        /\/api\/conversations\/[0-9a-f-]{36}\/messages/i.test(res.url()),
      { timeout: 45_000 },
    )
    await sendButton(page).click()
    const created = await posted
    expect(created.ok()).toBe(true)
    const priorId = String(created.url()).match(/\/api\/conversations\/([0-9a-f-]{36})/i)?.[1]
    expect(priorId).toBeTruthy()
    await expect(page.getByText(prior)).toBeVisible({ timeout: 45_000 })
    const before = await page.request.get('/api/conversations')
    const beforeBody = await before.json()
    const beforeIds = new Set((beforeBody.conversations || []).map((row) => row.id))

    await page.context().clearCookies()
    await page.goto('/chat')
    const marker = `guest-existing-${Date.now()}`
    await page.evaluate((text) => {
      sessionStorage.setItem(
        'parle.chat.guestDraft.v1',
        JSON.stringify({
          messages: [
            { role: 'user', text, at: Date.now() },
            { role: 'assistant', text: 'guest assistant kept', at: Date.now() + 1 },
          ],
          chatModeId: 'talk',
        }),
      )
    }, `synthetic guest onto existing ${marker}`)

    const importRes = await loginWithDraft(page, EXISTING_EMAIL)
    expect(importRes.ok()).toBe(true)
    const imported = await importRes.json()
    expect(imported.ok).toBe(true)
    expect(imported.conversationId).toBeTruthy()
    expect(imported.conversationId).not.toBe(priorId)
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })

    const after = await page.request.get('/api/conversations')
    const afterBody = await after.json()
    const afterIds = new Set((afterBody.conversations || []).map((row) => row.id))
    for (const id of beforeIds) {
      expect(afterIds.has(id), `prior conversation ${id} missing after guest import`).toBe(true)
    }
    const guestRow = (afterBody.conversations || []).find((row) => row.id === imported.conversationId)
    expect(guestRow.origin).toBe('guest_import')
    const priorDetail = await page.request.get(`/api/conversations/${priorId}`)
    const priorBody = await priorDetail.json()
    expect((priorBody.messages || []).some((row) => String(row.text || '').includes(prior))).toBe(true)
    expect((priorBody.messages || []).some((row) => String(row.text || '').includes(marker))).toBe(false)
    const guestDetail = await page.request.get(`/api/conversations/${imported.conversationId}`)
    const guestBody = await guestDetail.json()
    expect((guestBody.messages || []).some((row) => String(row.text || '').includes(marker))).toBe(true)
  })

  test('failed import retains browser guest history and does not clear it', async ({ page }) => {
    test.setTimeout(60_000)
    const marker = `guest-fail-${Date.now()}`
    await page.route('**/api/chat/import-guest', async (route) => {
      await route.fulfill({
        status: 503,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'write_unavailable' }),
      })
    })
    await page.goto('/chat')
    await page.evaluate((text) => {
      sessionStorage.setItem(
        'parle.chat.guestDraft.v1',
        JSON.stringify({
          messages: [{ role: 'user', text, at: Date.now() }],
          chatModeId: 'talk',
        }),
      )
    }, `retain this guest source ${marker}`)
    await loginWithDraft(page, EMPTY_EMAIL).catch(() => {})
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    const retained = await page.evaluate(() => sessionStorage.getItem('parle.chat.guestDraft.v1'))
    expect(retained).toContain(marker)
  })
})

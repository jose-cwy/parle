const { test, expect } = require('@playwright/test')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3083'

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
      }),
    )
  }, messages)
}

async function loginImport(page, sessionEnv) {
  const value = token(sessionEnv)
  expect(value, `${sessionEnv} missing`).toBeTruthy()
  const imported = page.waitForResponse(
    (res) => res.request().method() === 'POST' && res.url().includes('/api/chat/import-guest'),
    { timeout: 30_000 },
  )
  await page.context().addCookies([{ name: 'hs_session', value, url: BASE }])
  await page.goto('/chat')
  return imported
}

async function cookieRequest(page, path, options = {}) {
  return page.request.fetch(`${BASE}${path}`, {
    ...options,
    headers: {
      ...(options.headers || {}),
    },
  })
}

test.describe('V2 guest import persistence', () => {
  test('empty account persists guest turns as a V2 conversation', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `guest-empty-${Date.now()}`
    const second = `guest-empty-2-${Date.now()}`
    await plantDraft(page, [
      { role: 'user', text: `synthetic guest first ${marker}`, at: Date.now() - 2 },
      { role: 'assistant', text: 'guest assistant first', at: Date.now() - 1 },
      { role: 'user', text: `synthetic guest second ${second}`, at: Date.now() },
    ])

    const importRes = await loginImport(page, 'TEST_PARLE_SESSION_EMPTY')
    expect(importRes.ok()).toBe(true)
    const imported = await importRes.json()
    expect(imported.ok).toBe(true)
    expect(imported.conversationId).toBeTruthy()
    expect(imported.origin).toBe('guest_import')

    const listed = await cookieRequest(page, '/api/conversations')
    expect(listed.ok()).toBe(true)
    const listBody = await listed.json()
    const guestRows = (listBody.conversations || []).filter((row) => row.origin === 'guest_import')
    expect(guestRows.length).toBe(1)
    expect(guestRows[0].id).toBe(imported.conversationId)

    const detail = await cookieRequest(page, `/api/conversations/${imported.conversationId}`)
    expect(detail.ok()).toBe(true)
    const detailBody = await detail.json()
    const texts = (detailBody.messages || []).map((row) => String(row.text || ''))
    expect(texts.some((text) => text.includes(marker))).toBe(true)
    expect(texts.some((text) => text.includes(second))).toBe(true)
    expect(texts.findIndex((text) => text.includes(marker))).toBeLessThan(
      texts.findIndex((text) => text.includes(second)),
    )
    const messageCount = (detailBody.messages || []).length

    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    const cleared = await page.evaluate(() => sessionStorage.getItem('parle.chat.guestDraft.v1'))
    expect(cleared).toBeFalsy()
    await page.reload()
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(second).first()).toBeVisible({ timeout: 20_000 })

    const retry = await page.evaluate(async (messages) => {
      const res = await fetch('/api/chat/import-guest', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ messages }),
      })
      return { ok: res.ok, status: res.status, body: await res.json().catch(() => null) }
    }, [
      { role: 'user', text: `synthetic guest first ${marker}`, at: Date.now() - 2 },
      { role: 'assistant', text: 'guest assistant first', at: Date.now() - 1 },
      { role: 'user', text: `synthetic guest second ${second}`, at: Date.now() },
    ])
    expect(retry.ok, `retry import-guest ${retry.status}`).toBe(true)
    expect(retry.body.conversationId).toBe(imported.conversationId)
    expect(retry.body.imported === 0 || retry.body.skipped === true).toBe(true)

    const afterRetry = await cookieRequest(page, `/api/conversations/${imported.conversationId}`)
    const afterBody = await afterRetry.json()
    expect((afterBody.messages || []).length).toBe(messageCount)

    const ownerGet = await page.request.get(`/api/conversations/${imported.conversationId}`)
    expect(ownerGet.status()).toBe(200)

    const strangerToken = token('TEST_PARLE_SESSION_STRANGER')
    expect(strangerToken, 'stranger session').toBeTruthy()
    const strangerContext = await page.context().browser().newContext()
    try {
      await strangerContext.addCookies([
        { name: 'hs_session', value: strangerToken, url: BASE },
      ])
      const stolen = await strangerContext.request.get(`${BASE}/api/conversations/${imported.conversationId}`)
      expect(stolen.status()).toBe(404)
    } finally {
      await strangerContext.close()
    }

    const anonContext = await page.context().browser().newContext()
    try {
      const anon = await anonContext.request.get(`${BASE}/api/conversations/${imported.conversationId}`)
      expect(anon.status()).toBe(401)
    } finally {
      await anonContext.close()
    }
  })

  test('existing V2 account keeps prior chats and still imports a separate guest conversation', async ({ page }) => {
    test.setTimeout(90_000)
    const priorId = process.env.TEST_PARLE_EXISTING_V2_CONVERSATION_ID
    const priorMarker = process.env.TEST_PARLE_EXISTING_V2_MARKER
    expect(priorId).toBeTruthy()
    const marker = `guest-existing-${Date.now()}`
    await plantDraft(page, [
      { role: 'user', text: `synthetic guest onto existing ${marker}`, at: Date.now() },
      { role: 'assistant', text: 'guest assistant kept', at: Date.now() + 1 },
    ])

    const importRes = await loginImport(page, 'TEST_PARLE_SESSION_EXISTING_V2')
    expect(importRes.ok()).toBe(true)
    const imported = await importRes.json()
    expect(imported.ok).toBe(true)
    expect(imported.conversationId).toBeTruthy()
    expect(imported.conversationId).not.toBe(priorId)
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })

    const listed = await cookieRequest(page, '/api/conversations')
    const afterBody = await listed.json()
    const ids = new Set((afterBody.conversations || []).map((row) => row.id))
    expect(ids.has(priorId)).toBe(true)
    expect(ids.has(imported.conversationId)).toBe(true)
    const guestRows = (afterBody.conversations || []).filter((row) => row.origin === 'guest_import')
    expect(guestRows.length).toBe(1)

    const priorDetail = await cookieRequest(page, `/api/conversations/${priorId}`)
    const priorBody = await priorDetail.json()
    expect((priorBody.messages || []).some((row) => String(row.text || '').includes(priorMarker))).toBe(true)
    expect((priorBody.messages || []).some((row) => String(row.text || '').includes(marker))).toBe(false)

    const guestDetail = await cookieRequest(page, `/api/conversations/${imported.conversationId}`)
    const guestBody = await guestDetail.json()
    expect((guestBody.messages || []).some((row) => String(row.text || '').includes(marker))).toBe(true)
    expect((guestBody.messages || []).some((row) => String(row.text || '').includes(priorMarker))).toBe(false)
  })

  test('legacy-history account imports guest turns without writing chat_memory', async ({ page }) => {
    test.setTimeout(90_000)
    const legacyMarker = process.env.TEST_PARLE_LEGACY_MARKER
    expect(legacyMarker).toBeTruthy()
    const marker = `guest-legacy-${Date.now()}`
    await plantDraft(page, [
      { role: 'user', text: `synthetic guest with legacy ${marker}`, at: Date.now() },
    ])

    const importRes = await loginImport(page, 'TEST_PARLE_SESSION_LEGACY')
    expect(importRes.ok()).toBe(true)
    const imported = await importRes.json()
    expect(imported.ok).toBe(true)
    expect(imported.origin).toBe('guest_import')
    await expect.poll(async () => {
      const guestDetail = await cookieRequest(page, `/api/conversations/${imported.conversationId}`)
      if (!guestDetail.ok()) return `status:${guestDetail.status()}`
      const guestBody = await guestDetail.json()
      const texts = (guestBody.messages || []).map((row) => String(row.text || ''))
      return texts.some((row) => row.includes(marker))
        ? 'ok'
        : `missing:${texts.length}:${guestDetail.status()}`
    }, { timeout: 20_000 }).toBe('ok')
    await page.goto(`/chat?c=${imported.conversationId}`)
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })

    const history = await cookieRequest(page, '/api/chat/history')
    expect(history.ok()).toBe(true)
    const historyText = JSON.stringify(await history.json())
    expect(historyText).toContain(legacyMarker)
    expect(historyText).not.toContain(marker)

    const listed = await cookieRequest(page, '/api/conversations')
    const listBody = await listed.json()
    const guestRows = (listBody.conversations || []).filter((row) => row.origin === 'guest_import')
    expect(guestRows.length).toBe(1)
    expect(guestRows[0].id).toBe(imported.conversationId)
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
    await plantDraft(page, [{ role: 'user', text: `retain this guest source ${marker}`, at: Date.now() }])
    await loginImport(page, 'TEST_PARLE_SESSION_FAIL').catch(() => {})
    await expect(page.getByText(marker).first()).toBeVisible({ timeout: 20_000 })
    const retained = await page.evaluate(() => sessionStorage.getItem('parle.chat.guestDraft.v1'))
    expect(retained).toContain(marker)
  })
})

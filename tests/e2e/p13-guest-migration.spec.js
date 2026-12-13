const { test, expect } = require('@playwright/test')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const EMPTY_EMAIL = 'testuser_guest_empty@parle.test'
const STRANGER_EMAIL = 'testuser_b@parle.test'

async function waitStore(page) {
  await page.waitForFunction(() => Boolean(window.__parleGuestLocalStore), null, { timeout: 45_000 })
}

async function evaluateStable(page, fn, arg) {
  let lastError
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await waitStore(page)
      return await page.evaluate(fn, arg)
    } catch (error) {
      lastError = error
      if (!/Execution context was destroyed|Cannot read properties of undefined/i.test(String(error))) {
        throw error
      }
      await page.waitForTimeout(400)
    }
  }
  throw lastError
}

async function plantGuest(page, { text, modeId, title }) {
  await page.goto(`${BASE}/chat`)
  await waitStore(page)
  return evaluateStable(page, async ({ text, modeId, title }) => {
    const created = await window.__parleGuestLocalStore.put({
      title,
      modeId,
      messages: [
        { role: 'user', text, at: Date.now() },
        { role: 'assistant', text: 'held locally', at: Date.now() + 1 },
      ],
    })
    localStorage.removeItem('parle.guest.import.prompt.v1')
    const moments = JSON.parse(localStorage.getItem('parle.moments.guest.v1') || '[]')
    moments.unshift({
      id: `guest-${Date.now()}`,
      text: `moment for ${text}`,
      source: 'excerpt',
      conversationId: created.conversation.id,
      createdAt: new Date().toISOString(),
      conversationAvailable: true,
      guest: true,
    })
    localStorage.setItem('parle.moments.guest.v1', JSON.stringify(moments.slice(0, 20)))
    return created
  }, { text, modeId, title })
}

async function login(page, email) {
  await page.goto(`${BASE}/login`)
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: /^log in$/i }).click()
  await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 })
  await page.goto(`${BASE}/chat`)
}

test.describe('P1.3 consent-based guest import', () => {
  test('skipping does not upload; import then retains local copies', async ({ page, browser }) => {
    test.setTimeout(120_000)
    const one = `p13-keep-${Date.now()}`
    const two = `p13-second-${Date.now()}`
    await plantGuest(page, { text: one, modeId: 'vent', title: 'Rain night' })
    await plantGuest(page, { text: two, modeId: 'talk', title: 'Second thread' })

    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && /import-guest/.test(req.url())) posts.push(req.url())
    })

    await login(page, EMPTY_EMAIL)
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('dialog')).toContainText(/2 conversations/i)
    await page.getByRole('button', { name: /^not now$/i }).click()
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toHaveCount(0)
    expect(posts.some((url) => url.includes('import-guest-conversations'))).toBe(false)

    await page.reload()
    await page.waitForTimeout(1500)
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toHaveCount(0)

    const settings = page.getByRole('button', { name: 'Settings' })
    if (!(await settings.isVisible().catch(() => false))) {
      const openSidebar = page.getByRole('button', { name: 'Open sidebar' })
      if (await openSidebar.count()) await openSidebar.first().click()
    }
    await settings.click()
    const importBtn = page.getByRole('button', { name: /^import conversations$/i })
    if (await importBtn.count()) {
      await importBtn.last().click()
    } else {
      await page.evaluate(() => {
        window.localStorage.removeItem('parle.guest.import.prompt.v1')
      })
      await page.reload()
      await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 20_000 })
    }
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.getByRole('button', { name: /^done$/i })).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('dialog')).toContainText(/account history|nothing new/i)
    expect(posts.some((url) => url.includes('/api/chat/import-guest-conversations'))).toBe(true)
    expect(posts.some((url) => url.endsWith('/api/chat/import-guest'))).toBe(false)

    await expect.poll(async () => {
      const listed = await page.request.get(`${BASE}/api/conversations`)
      if (!listed.ok()) return 0
      const body = await listed.json()
      return (body.conversations || []).filter((row) => row.origin === 'guest_import').length
    }, { timeout: 20_000 }).toBeGreaterThanOrEqual(2)
    const listed = await page.request.get(`${BASE}/api/conversations`)
    expect(listed.ok()).toBe(true)
    const body = await listed.json()
    const imported = (body.conversations || []).filter((row) => row.origin === 'guest_import')
    const blob = JSON.stringify(body)
    expect(blob).toContain('Rain night')
    const detailId = imported[0].id
    const detail = await page.request.get(`${BASE}/api/conversations/${detailId}`)
    const detailBody = await detail.json()
    const texts = (detailBody.messages || []).map((row) => row.text).join('\n')
    expect(texts.includes(one) || texts.includes(two)).toBe(true)

    const local = await evaluateStable(page, async () => {
      const rows = await window.__parleGuestLocalStore.list()
      return rows.map((row) => (row.messages || []).map((msg) => msg.text).join(' '))
    })
    expect(local.some((text) => text.includes(one))).toBe(true)

    await page.getByRole('button', { name: /^done$/i }).click()
    await page.reload()
    await expect(page.getByText(one).first()).toBeVisible({ timeout: 20_000 }).catch(async () => {
      await page.goto(`${BASE}/chat?c=${detailId}`)
      await expect(page.getByText(one).or(page.getByText(two)).first()).toBeVisible({ timeout: 20_000 })
    })

    const stranger = await browser.newContext()
    const strangerPage = await stranger.newPage()
    try {
      await login(strangerPage, STRANGER_EMAIL)
      const stolen = await strangerPage.request.get(`${BASE}/api/conversations/${detailId}`)
      expect([401, 404].includes(stolen.status())).toBe(true)
    } finally {
      await stranger.close()
    }
  })

  test('duplicate import does not create extra conversations', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `p13-dup-${Date.now()}`
    const planted = await plantGuest(page, { text: marker, modeId: 'cross', title: 'Dup thread' })
    await login(page, EMPTY_EMAIL)
    const payload = {
      consent: true,
      conversations: [{
        guestId: planted.conversation.id,
        title: 'Dup thread',
        modeId: 'cross',
        createdAt: Date.now(),
        messages: planted.conversation.messages,
      }],
      moments: [],
    }
    const first = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload })
    expect(first.ok()).toBe(true)
    const firstBody = await first.json()
    expect(firstBody.ok).toBe(true)
    const before = await page.request.get(`${BASE}/api/conversations`)
    const beforeIds = ((await before.json()).conversations || [])
      .filter((row) => row.origin === 'guest_import')
      .map((row) => row.id)
      .sort()
    const second = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload })
    expect(second.ok()).toBe(true)
    const secondBody = await second.json()
    expect(secondBody.mappings[0].conversationId).toBe(firstBody.mappings[0].conversationId)
    expect(secondBody.mappings[0].skipped).toBe(true)
    const after = await page.request.get(`${BASE}/api/conversations`)
    const afterIds = ((await after.json()).conversations || [])
      .filter((row) => row.origin === 'guest_import')
      .map((row) => row.id)
      .sort()
    expect(afterIds).toEqual(beforeIds)
  })

  test('consent false is rejected', async ({ page }) => {
    await page.goto(`${BASE}/login`)
    await page.locator('input[type="email"]').fill(EMPTY_EMAIL)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: /^log in$/i }).click()
    await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 })
    const res = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: {
        consent: false,
        conversations: [{
          guestId: '33333333-3333-4333-8333-333333333333',
          messages: [{ role: 'user', text: 'nope', at: Date.now() }],
        }],
      },
    })
    expect(res.status()).toBe(400)
    const body = await res.json()
    expect(body.error).toBe('consent_required')
  })
})

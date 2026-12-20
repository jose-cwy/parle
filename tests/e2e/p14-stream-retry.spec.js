const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { composer, waitForChatReady } = require('./helpers/chatReady')

loadEnvLocal()

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const EMAIL = process.env.TEST_PARLE_EMAIL || 'testuser_a@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
}

function userPanel(page, text) {
  return page.locator('.parle-canvas-user__panel').filter({ hasText: text })
}

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 4_000 })
    await gotIt.click()
  } catch {
    /* already accepted */
  }
}

async function cookieLogin(page, email = EMAIL) {
  const login = await page.request.post(`${BASE}/api/auth/login`, {
    data: { email, password: PASSWORD },
  })
  if (!login.ok()) {
    throw new Error(`synthetic login failed ${login.status()} ${String(await login.text()).slice(0, 180)}`)
  }
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await dismissTips(page)
}

async function mockGuestUsage(page) {
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 40, limit: 40 }),
    }),
  )
}

function sseEvent(payload) {
  return `data: ${JSON.stringify(payload)}\n\n`
}

async function stubGuestSend(page, kind) {
  await page.unroute('**/api/chat/guest-send').catch(() => {})
  await page.route('**/api/chat/guest-send', async (route) => {
    if (kind === 'fail401') {
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sseEvent({ error: 'provider_error', done: true, retryable: false, reply: '' }),
      })
    }
    if (kind === 'fail429') {
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sseEvent({ error: 'provider_error', done: true, retryable: true, reply: '' }),
      })
    }
    if (kind === 'empty') {
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sseEvent({ error: 'provider_error', done: true, retryable: true, reply: '', partial: false }),
      })
    }
    if (kind === 'partial') {
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body:
          sseEvent({ delta: 'partial-token' })
          + sseEvent({ error: 'provider_error', done: true, retryable: true, reply: '', partial: true }),
      })
    }
    if (kind === 'slow') {
      await new Promise((resolve) => setTimeout(resolve, 400))
      return route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: sseEvent({ delta: 'stub-slow', done: true, reply: 'stub-slow' }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: sseEvent({ delta: 'stub-ok', done: true, reply: 'stub-ok' }),
    })
  })
}

async function sendTurn(page, text) {
  const field = composer(page)
  await field.fill(text)
  await expect(field).toHaveValue(text)
  await field.press('Enter')
}

test.describe('P1.4 streaming and retry', () => {
  test('guest live Luna send persists one user and one assistant turn', async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await dismissTips(page)
    const marker = `p14-guest-live-${Date.now()}`
    await sendTurn(page, `I feel heavy tonight. ${marker}`)
    await expect(userPanel(page, marker)).toBeVisible({ timeout: 20_000 })
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 70_000 })
    const assistant = page.locator('.parle-canvas-assistant').filter({ hasNot: page.locator('.parle-canvas-thinking') })
    await expect(assistant.first()).toBeVisible({ timeout: 20_000 })
    const assistantText = String(await assistant.first().innerText()).trim()
    expect(assistantText.length).toBeGreaterThan(8)
    expect(assistantText).not.toMatch(/couldn't respond just now/i)
    await page.reload()
    await dismissTips(page)
    await expect(userPanel(page, marker)).toBeVisible({ timeout: 20_000 })
    await expect(assistant.first()).toBeVisible({ timeout: 20_000 })
  })

  test('guest injected failures never look like successful replies', async ({ page }) => {
    test.setTimeout(60_000)
    await mockGuestUsage(page)
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await dismissTips(page)

    await stubGuestSend(page, 'fail401')
    const marker = `p14-g-401-${Date.now()}`
    await sendTurn(page, marker)
    await expect(userPanel(page, marker)).toBeVisible()
    await expect(page.getByText(/couldn't respond just now/i).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: /^retry$/i })).toHaveCount(0)
    await expect(composer(page)).toBeEnabled({ timeout: 10_000 })

    await stubGuestSend(page, 'fail429')
    const skip = page.getByRole('button', { name: /skip onboarding/i })
    await skip.click({ timeout: 2_000 }).catch(() => {})
    await expect(composer(page)).toBeEnabled({ timeout: 10_000 })
    const marker429 = `p14-g-429-${Date.now()}`
    await sendTurn(page, marker429)
    await expect(userPanel(page, marker429)).toBeVisible()
    await expect(page.getByRole('button', { name: /^retry$/i })).toBeVisible({ timeout: 15_000 })
    await expect(composer(page)).toBeEnabled({ timeout: 10_000 })

    await stubGuestSend(page, 'partial')
    const markerPartial = `p14-g-partial-${Date.now()}`
    await sendTurn(page, markerPartial)
    await expect(page.getByText(/couldn't respond just now/i).first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.parle-canvas-assistant').getByText('partial-token')).toHaveCount(0)
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0)
  })

  test('guest rapid send stays a single user turn', async ({ page }) => {
    test.setTimeout(45_000)
    await mockGuestUsage(page)
    await stubGuestSend(page, 'slow')
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await dismissTips(page)
    const marker = `p14-g-rapid-${Date.now()}`
    await composer(page).fill(marker)
    await sendButton(page).click()
    await sendButton(page).click({ force: true }).catch(() => {})
    await expect(userPanel(page, marker)).toHaveCount(1)
    await expect(page.locator('.parle-canvas-assistant').getByText('stub-slow')).toBeVisible({ timeout: 15_000 })
    await expect(composer(page)).toBeEnabled({ timeout: 15_000 })
  })

  test('guest Chat and Focus stream the same stub reply', async ({ page }) => {
    test.setTimeout(45_000)
    await mockGuestUsage(page)
    await stubGuestSend(page, 'ok')
    await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await dismissTips(page)
    const marker = `p14-g-focus-${Date.now()}`
    await sendTurn(page, marker)
    await expect(page.locator('.parle-canvas-assistant').getByText('stub-ok').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Save to Moments' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy reply' })).toBeVisible()
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.getByText(marker).first()).toBeVisible()
    await expect(page.locator('.parle-canvas-assistant').getByText('stub-ok').first()).toBeVisible()
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
  })

  test('authenticated Luna send, same-key retry, concurrent POST', async ({ page }) => {
    test.setTimeout(120_000)
    try {
      await cookieLogin(page, EMAIL)
      const live = `p14-auth-live-${Date.now()}`
      await sendTurn(page, `Say only the word moonlight. ${live}`)
      await expect(userPanel(page, live)).toBeVisible({ timeout: 20_000 })
      await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 70_000 })
      await expect(page.locator('.parle-canvas-assistant').filter({ hasNot: page.locator('.parle-canvas-thinking') }).first()).toBeVisible()

      await page.evaluate(() => {
        window.__PARLE_V2_STUB = 'fail'
      })
      const failMarker = `p14-auth-fail-${Date.now()}`
      const field = composer(page)
      await field.fill(failMarker)
      await expect(field).toHaveValue(failMarker)
      await sendButton(page).click()
      await expect(userPanel(page, failMarker)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText(/couldn't respond just now|did not come through|your message is saved/i).first()).toBeVisible({
        timeout: 20_000,
      })
      const listed = await page.request.get(`${BASE}/api/conversations`)
      const convos = (await listed.json()).conversations || []
      const urlId = new URL(page.url()).searchParams.get('c')
      const active = convos.find((row) => row.id === urlId) || convos[0]
      expect(active?.id).toBeTruthy()
      const detailFail = await (await page.request.get(`${BASE}/api/conversations/${active.id}`)).json()
      expect((detailFail.messages || []).filter((row) => row.role === 'user' && row.text === failMarker).length).toBe(1)
      expect((detailFail.messages || []).some((row) => row.role === 'assistant' && /provider_down|FALLBACK/i.test(row.text || ''))).toBe(false)

      const key = `p14-retry-${Date.now()}`
      const retryText = `retry-same-key-${key}`
      await page.request.post(`${BASE}/api/conversations/${active.id}/messages`, {
        data: { text: retryText, modeId: 'cross', idempotencyKey: key, testStub: 'fail' },
      })
      const retried = await page.request.post(`${BASE}/api/conversations/${active.id}/messages`, {
        data: { text: retryText, modeId: 'cross', idempotencyKey: key, testStub: 'ok' },
      })
      expect(retried.ok()).toBe(true)
      const after = await (await page.request.get(`${BASE}/api/conversations/${active.id}`)).json()
      expect((after.messages || []).filter((row) => row.role === 'user' && row.text === retryText).length).toBe(1)
      expect((after.messages || []).some((row) => row.role === 'assistant' && /stub-ok/.test(row.text || ''))).toBe(true)

      const concurrentKey = `p14-two-tab-${Date.now()}`
      const concurrentText = `two-tab-same-key-${concurrentKey}`
      const [first, second] = await Promise.all([
        page.request.post(`${BASE}/api/conversations/${active.id}/messages`, {
          data: { text: concurrentText, modeId: 'vent', idempotencyKey: concurrentKey, testStub: 'slow' },
        }),
        page.request.post(`${BASE}/api/conversations/${active.id}/messages`, {
          data: { text: concurrentText, modeId: 'vent', idempotencyKey: concurrentKey, testStub: 'slow' },
        }),
      ])
      const statuses = [first.status(), second.status()].sort()
      expect(statuses.every((code) => code === 200 || code === 409 || code === 429)).toBe(true)
      expect(statuses.filter((code) => code === 200).length).toBeGreaterThanOrEqual(1)
      const concurrent = await (await page.request.get(`${BASE}/api/conversations/${active.id}`)).json()
      expect((concurrent.messages || []).filter((row) => row.role === 'user' && row.text === concurrentText).length).toBe(1)

      for (const modeId of ['emotional', 'logical', 'vent', 'cross']) {
        const res = await page.request.post(`${BASE}/api/conversations/${active.id}/messages`, {
          data: { text: `mode ${modeId}`, modeId, idempotencyKey: `p14-mode-${modeId}-${Date.now()}`, testStub: 'ok' },
        })
        expect(res.ok()).toBe(true)
      }
    } finally {
      await page.evaluate(() => {
        window.__PARLE_V2_STUB = 'ok'
      }).catch(() => {})
    }
  })
})

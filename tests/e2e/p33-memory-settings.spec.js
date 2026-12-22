const { test, expect } = require('@playwright/test')
const { waitForChatReady } = require('./helpers/chatReady')
const {
  EMAIL: P33B_EMAIL,
  PASSWORD: P33B_PASSWORD,
  seedP33bLivingProfile,
  loadStoredP33bProfile,
  assertP33bTombstone,
} = require('./helpers/seedP33bLivingProfile')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 6_000 })
    await gotIt.click()
  } catch {
    /* already accepted */
  }
}

async function mockAuthedSettings(page, { summary = 'They talked about Kendra on the rooftop.' } = {}) {
  let storedSummary = summary
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        user: {
          id: '00000000-0000-4000-8000-000000000001',
          email: 'p33@parle.test',
          email_verified: true,
          emailVerified: true,
        },
      }),
    }),
  )
  await page.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: true, writes: true, generationReadOnly: false }),
    }),
  )
  await page.route('**/api/chat/context', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        memory_enabled: true,
        personalisation_enabled: true,
        has_last_session_summary: Boolean(storedSummary),
      }),
    }),
  )
  await page.route('**/api/conversations**', (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversations: [] }),
      })
    }
    return route.continue()
  })
  await page.route('**/api/user/settings', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        memory_enabled: true,
        personalisation_enabled: true,
        preferred_name: 'p33',
      }),
    }),
  )
  await page.route('**/api/user/living-profile', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        groups: [
          {
            label: 'People & situation',
            items: [{ id: 'fact-kendra', text: 'Someone you talk about as Kendra.' }],
          },
        ],
      }),
    }),
  )
  await page.route('**/api/user/last-session-summary', async (route) => {
    if (route.request().method() === 'DELETE') {
      storedSummary = null
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summary: null, hasSummary: false }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ summary: storedSummary, hasSummary: Boolean(storedSummary) }),
    })
  })
}

async function openMemorySettings(page) {
  await waitForChatReady(page, { timeout: 45_000 })
  if ((page.viewportSize()?.width || 1280) < 768) {
    const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    await expect(toggle).toBeVisible({ timeout: 15_000 })
    await toggle.click()
  }
  const settingsBtn = page.getByRole('button', { name: 'Settings', exact: true })
  await expect(settingsBtn).toBeVisible({ timeout: 15_000 })
  await settingsBtn.click()
}

test.describe('P3.3 memory settings', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(90_000)

  test('owner can view last-session note, remove a remembered person, and keep controls reachable', async ({ page }) => {
    await mockAuthedSettings(page)
    await page.goto('/chat')
    await openMemorySettings(page)
    await expect(page.getByText('What parlé remembers')).toBeVisible()
    await expect(page.getByText(/Someone you talk about as Kendra/i)).toBeVisible()
    await page.locator('.parle-settings-popup__body').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(page.getByRole('button', { name: 'Remove' }).first()).toBeVisible()
    await expect(page.getByText('Last-session note', { exact: true })).toBeVisible()
    await expect(page.getByText(/Kendra on the rooftop/)).toBeVisible()
    await page.getByRole('button', { name: 'Clear last-session note' }).click()
    await page.getByRole('button', { name: 'Confirm clear' }).click()
    await expect(page.getByText('No last-session note is stored right now.')).toBeVisible()
  })

  test('owner can view and clear last-session note', async ({ page }) => {
    test.skip(page.viewportSize()?.width < 768, 'desktop settings rail')
    await mockAuthedSettings(page)
    await page.goto('/chat')
    await openMemorySettings(page)
    await expect(page.getByText('Last-session note', { exact: true })).toBeVisible()
    await expect(page.getByText(/Kendra on the rooftop/)).toBeVisible()
    await expect(page.getByText('A short encrypted note from your last remembered chat. Clearing it does not delete the conversation.')).toBeVisible()
    await page.locator('.parle-settings-popup__body').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await page.getByRole('button', { name: 'Clear last-session note' }).click()
    await page.getByRole('button', { name: 'Confirm clear' }).click()
    await expect(page.getByText('No last-session note is stored right now.')).toBeVisible()
  })
})

async function openSidebar(page) {
  const toggle = page
    .getByRole('button', { name: /open sidebar|open chat menu/i })
    .filter({ visible: true })
    .first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click()
    await page.locator('aside.parle-chat-sidebar--open, [aria-label="Chat sidebar"]').first().waitFor({
      state: 'visible',
      timeout: 8_000,
    })
  }
}

async function loginTestUser(page, { email = 'testuser_a@parle.test', password = 'TestPassword123!' } = {}) {
  await page.goto('/login')
  await page.getByLabel('Email').fill(email)
  await page.getByLabel('Password').fill(password)
  await page.getByRole('button', { name: 'Log in' }).click()
  await page.waitForURL(/\/(chat|dashboard)/, { timeout: 30_000 })
  await page.goto('/chat', { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page, { timeout: 45_000 })
  await dismissTips(page)
}

test.describe('P3.3b real living-profile deletion', () => {
  test.skip(!process.env.RUN_P33B_BROWSER, 'needs synthetic seeded origin')
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(180_000)

  test('owner removes an eligible fact without mocking living-profile', async ({ page }) => {
    test.skip(page.viewportSize()?.width < 768, 'desktop settings rail')
    const fixture = await seedP33bLivingProfile()
    const before = await loadStoredP33bProfile(fixture.userId)
    expect((before?.facts || []).some((fact) => /Kendra/i.test(fact.text || ''))).toBeTruthy()
    expect((before?.facts || []).some((fact) => /Mei/i.test(fact.text || ''))).toBeTruthy()
    await loginTestUser(page, { email: P33B_EMAIL, password: P33B_PASSWORD })
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByText('What parlé remembers')).toBeVisible()
    await expect(page.getByText(/Someone you talk about as Kendra/i)).toBeVisible()
    await expect(page.getByText(/Someone you talk about as Mei/i)).toBeVisible()
    await page.locator('.parle-settings-popup__body').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    const kendraRow = page.locator('li').filter({ hasText: /Someone you talk about as Kendra/i })
    await kendraRow.getByRole('button', { name: 'Remove' }).click()
    await expect(page.getByText(/Someone you talk about as Kendra/i)).toHaveCount(0)
    await expect(page.getByText(/Someone you talk about as Mei/i)).toBeVisible()
    await page.getByRole('button', { name: 'Close settings' }).click()
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByText(/Someone you talk about as Kendra/i)).toHaveCount(0)
    await expect(page.getByText(/Someone you talk about as Mei/i)).toBeVisible()
    await expect(page.getByText('Last-session note', { exact: true })).toBeVisible()
    const listed = await page.request.get('/api/user/living-profile')
    expect(listed.ok()).toBeTruthy()
    const body = await listed.json()
    expect(JSON.stringify(body)).not.toMatch(/Kendra/i)
    expect(JSON.stringify(body)).toMatch(/Mei/i)
    const stored = await loadStoredP33bProfile(fixture.userId)
    expect((stored?.facts || []).some((fact) => /Kendra/i.test(fact.text || fact.key))).toBeFalsy()
    expect((stored?.facts || []).some((fact) => /Mei/i.test(fact.text || fact.key))).toBeTruthy()
    expect((stored?.deletedKeys || []).some((item) => /kendra/i.test(item.id || item))).toBeTruthy()
    await assertP33bTombstone(fixture.userId)
  })

  test('mobile can open memory settings and reach Remove', async ({ page }) => {
    test.skip((page.viewportSize()?.width || 1280) >= 768, 'mobile only')
    await seedP33bLivingProfile()
    await loginTestUser(page, { email: P33B_EMAIL, password: P33B_PASSWORD })
    await page.goto('/chat')
    await dismissTips(page)
    await openSidebar(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible()
    await page.locator('.parle-settings-popup__body').evaluate((el) => {
      el.scrollTop = el.scrollHeight
    })
    await expect(page.getByText('What parlé remembers')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove' }).first()).toBeVisible()
    await expect(page.getByText('Last-session note', { exact: true })).toBeVisible()
  })
})

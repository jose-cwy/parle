const { test, expect } = require('@playwright/test')

test.skip(
  /parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''),
  'onboarding UX tests stay off production',
)

const V2_STATUS = {
  ui: true,
  writes: true,
  writesFlag: true,
  controlPresent: true,
  partial: false,
  historyReady: true,
  frozen: true,
  writableLegacy: false,
  generationReadOnly: false,
}

const ASSISTANT_TEXT = 'here with you in the rain. that wait is heavy.'

async function mockParleApis(page, { streamDelayMs = 350 } = {}) {
  await page.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify(V2_STATUS),
    }),
  )
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: null }),
    }),
  )
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 18, limit: 20 }),
    }),
  )
  await page.route('**/api/chat/repeat-sentiment', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ repeat: false }),
    }),
  )
  await page.route('**/api/feedback/product', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ shown: false }),
    }),
  )
  await page.route('**/api/chat/guest-send', async (route) => {
    if (streamDelayMs) await new Promise((resolve) => setTimeout(resolve, streamDelayMs))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        reply: ASSISTANT_TEXT,
        sessionToken: 'synthetic-guest-onboarding',
      }),
    })
  })
}

async function acceptGuestTerms(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ state: 'visible', timeout: 8_000 })
    await gotIt.click()
  } catch {
    /* already accepted in this context */
  }
}

function composer(page) {
  return page.getByPlaceholder(/say what's on your mind/i).filter({ visible: true }).first()
}

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
}

function onboardingDialog(page) {
  return page.getByRole('dialog', { name: /quick question so i can show up better/i })
}

async function openGuestChat(page) {
  await page.addInitScript(() => {
    try {
      if (!sessionStorage.getItem('parle_onboarding_test_ready')) {
        localStorage.removeItem('parle_onboarding_answered')
        localStorage.removeItem('parle_onboarding_reason')
        sessionStorage.removeItem('parle.chat.guestDraft.v1')
        sessionStorage.setItem('parle_onboarding_test_ready', '1')
      }
    } catch {
      /* ignore */
    }
  })
  await mockParleApis(page)
  await page.goto('/chat')
  await acceptGuestTerms(page)
}

async function sendFirstSyntheticTurn(page) {
  const input = composer(page)
  await expect(input).toBeVisible()
  await input.fill('hi, this is a synthetic check-in about waiting in the rain')
  const pending = page.waitForRequest(
    (req) => req.method() === 'POST' && /\/api\/chat\/guest-send/.test(req.url()),
  )
  await sendButton(page).click()
  return pending
}

test.describe('First-message onboarding', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('streams first reply then docks onboarding without blocking the composer', async ({ page }) => {
    await openGuestChat(page)
    const pending = await sendFirstSyntheticTurn(page)
    await pending
    await expect(onboardingDialog(page)).toHaveCount(0)
    const assistant = page.locator('.parle-chat-msg--assistant:not(.parle-chat-msg--typing)').last()
    await expect(assistant).toBeVisible({ timeout: 20_000 })
    await expect(assistant).toContainText(/here with you in the rain/i)
    const sheet = onboardingDialog(page)
    await expect(sheet).toBeVisible()
    await expect(page.locator('.parle-onboarding--docked.parle-onboarding--open')).toBeVisible()
    await expect(page.locator('.parle-onboarding--open .parle-onboarding__backdrop')).toHaveCount(0)
    await expect(composer(page)).toBeEnabled()
    await composer(page).click()
    await composer(page).fill('still here, another synthetic line')
    await expect(composer(page)).toHaveValue('still here, another synthetic line')
    await expect(sendButton(page)).toBeEnabled()
    await sendButton(page).click()
    await expect(page.getByText('still here, another synthetic line')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText('hi, this is a synthetic check-in about waiting in the rain')).toHaveCount(1)
    await expect(sheet).toBeVisible()
  })

  test('crisis hotlines show without requiring an onboarding choice', async ({ page }) => {
    await openGuestChat(page)
    await page.unroute('**/api/chat/guest-send')
    await page.route('**/api/chat/guest-send', async (route) => {
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          reply: 'If you are in danger, call 1767 or 1771. Emergency in Singapore: 995.',
        }),
      })
    })
    const input = composer(page)
    await expect(input).toBeVisible()
    await input.fill("i don't want to be here anymore")
    await sendButton(page).click()
    await expect(page.getByText(/1767/)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/1771/)).toBeVisible()
    await expect(composer(page)).toBeEnabled()
  })

  test('skip persists and does not return after refresh', async ({ page }) => {
    await openGuestChat(page)
    await sendFirstSyntheticTurn(page)
    const sheet = onboardingDialog(page)
    await expect(sheet).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /skip onboarding/i }).click()
    await expect(sheet).toHaveCount(0)
    const stored = await page.evaluate(() => ({
      answered: localStorage.getItem('parle_onboarding_answered'),
      reason: localStorage.getItem('parle_onboarding_reason'),
    }))
    expect(stored.answered).toBe('true')
    expect(stored.reason).toBe('skipped')

    await page.reload()
    await acceptGuestTerms(page)
    await expect(onboardingDialog(page)).toHaveCount(0)
    await expect(composer(page)).toBeEnabled()
    const afterReload = await page.evaluate(() => ({
      answered: localStorage.getItem('parle_onboarding_answered'),
      reason: localStorage.getItem('parle_onboarding_reason'),
    }))
    expect(afterReload.answered).toBe('true')
    expect(afterReload.reason).toBe('skipped')
    if (!(await page.getByText(/here with you in the rain/i).isVisible().catch(() => false))) {
      await composer(page).fill('synthetic post-refresh check-in')
      await sendButton(page).click()
      await expect(page.getByText(/here with you in the rain/i)).toBeVisible({ timeout: 20_000 })
      await expect(onboardingDialog(page)).toHaveCount(0)
    }
  })

  test('Escape dismisses onboarding and writes the skip preference', async ({ page }) => {
    await openGuestChat(page)
    await sendFirstSyntheticTurn(page)
    await expect(onboardingDialog(page)).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(onboardingDialog(page)).toHaveCount(0)
    const reason = await page.evaluate(() => localStorage.getItem('parle_onboarding_reason'))
    expect(reason).toBe('skipped')
  })

  test('returning guest with completed onboarding never sees the sheet', async ({ page }) => {
    await page.addInitScript(() => {
      try {
        localStorage.setItem('parle_onboarding_answered', 'true')
        localStorage.setItem('parle_onboarding_reason', 'heartbreak')
        sessionStorage.removeItem('parle.chat.guestDraft.v1')
      } catch {
        /* ignore */
      }
    })
    await mockParleApis(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await composer(page).fill('synthetic returning check-in')
    await sendButton(page).click()
    await expect(page.getByText(/here with you in the rain/i)).toBeVisible({ timeout: 20_000 })
    await expect(onboardingDialog(page)).toHaveCount(0)
  })
})

const SYNTH_USER = {
  id: '22222222-2222-4222-8222-222222222222',
  email: 'synthetic-onboarding@parle.test',
  preferred_name: 'Synth',
  emailVerified: true,
  mustVerify: false,
  legacyUnverified: false,
}

const SYNTH_CONVO = {
  id: '11111111-1111-4111-8111-111111111111',
  title: 'New Chat',
  origin: 'live',
  status: 'active',
  modeId: 'cross',
}

async function mockAuthenticatedApis(page, state) {
  await mockParleApis(page, { streamDelayMs: 80 })
  await page.unroute('**/api/auth/me')
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user: SYNTH_USER }),
    }),
  )
  await page.route('**/api/chat/context', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        onboarding_answered: state.answered,
        onboarding_reason: state.reason,
        memory_enabled: false,
        image_attach_consent: false,
      }),
    }),
  )
  await page.route('**/api/conversations/legacy', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
    }),
  )
  await page.route('**/api/chat/import-guest', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ imported: 0, skipped: true }),
    }),
  )
  await page.route(/\/api\/conversations\/[0-9a-f-]{36}\/messages$/i, (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ reply: ASSISTANT_TEXT, requestId: 'synthetic-req' }),
    }),
  )
  await page.route(/\/api\/conversations\/[0-9a-f-]{36}$/i, (route) => {
    if (route.request().method() === 'GET') {
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: SYNTH_CONVO, messages: [] }),
      })
    }
    return route.fulfill({ status: 200, contentType: 'application/json', body: '{}' })
  })
  await page.route('**/api/conversations', (route) => {
    if (route.request().method() === 'POST') {
      return route.fulfill({
        status: 201,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: SYNTH_CONVO }),
      })
    }
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        conversations: [],
        generation: { available: true, recovery: false, mode: 'live' },
      }),
    })
  })
  await page.route('**/api/conversations?**', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        conversations: [],
        generation: { available: true, recovery: false, mode: 'live' },
      }),
    }),
  )
  await page.route('**/api/user/onboarding', async (route) => {
    if (route.request().method() !== 'PATCH') {
      return route.fulfill({ status: 405, body: '' })
    }
    const body = route.request().postDataJSON() || {}
    state.patches.push(body)
    state.answered = true
    state.reason = body.reason || 'skipped'
    return route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ onboarding_answered: true, onboarding_reason: state.reason }),
    })
  })
}

test.describe('Authenticated first-message onboarding', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('docks after the first reply, keeps composer usable, and PATCHes skip once', async ({ page }) => {
    const state = { answered: false, reason: null, patches: [] }
    await mockAuthenticatedApis(page, state)
    await page.goto('/chat')
    await expect(composer(page)).toBeVisible({ timeout: 20_000 })
    await composer(page).fill('synthetic authenticated first message about rain')
    await sendButton(page).click()
    await expect(page.getByText(/here with you in the rain/i)).toBeVisible({ timeout: 20_000 })
    const sheet = onboardingDialog(page)
    await expect(sheet).toBeVisible()
    await expect(page.locator('.parle-onboarding--docked.parle-onboarding--open')).toBeVisible()
    await composer(page).fill('second synthetic authenticated line')
    await expect(sendButton(page)).toBeEnabled()
    await page.getByRole('button', { name: /skip onboarding/i }).click()
    await expect(sheet).toHaveCount(0)
    expect(state.patches).toEqual([{ reason: 'skipped' }])
    await page.reload()
    await expect(composer(page)).toBeVisible({ timeout: 20_000 })
    await composer(page).fill('post-refresh authenticated check-in')
    await sendButton(page).click()
    await expect(page.getByText(/here with you in the rain/i)).toBeVisible({ timeout: 20_000 })
    await expect(onboardingDialog(page)).toHaveCount(0)
    expect(state.patches).toHaveLength(1)
  })

  test('option click and Escape each write one authenticated preference', async ({ page }) => {
    const state = { answered: false, reason: null, patches: [] }
    await mockAuthenticatedApis(page, state)
    await page.goto('/chat')
    await composer(page).fill('synthetic authenticated option check')
    await sendButton(page).click()
    await expect(onboardingDialog(page)).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'heartbreak or breakup' }).click()
    await expect(onboardingDialog(page)).toHaveCount(0)
    expect(state.patches).toEqual([{ reason: 'heartbreak' }])

    const escapeState = { answered: false, reason: null, patches: [] }
    await mockAuthenticatedApis(page, escapeState)
    await page.goto('/chat')
    await composer(page).fill('synthetic authenticated escape check')
    await sendButton(page).click()
    await expect(onboardingDialog(page)).toBeVisible({ timeout: 20_000 })
    await page.keyboard.press('Escape')
    await expect(onboardingDialog(page)).toHaveCount(0)
    expect(escapeState.patches).toEqual([{ reason: 'skipped' }])
  })
})


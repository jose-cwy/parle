const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(
  /parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''),
  'voice closure tests stay off production',
)

const SHOT_DIR = path.join(__dirname, '../../docs/phase3/p35b/screenshots')
const LONG_REPLY =
  'I hear that tonight felt heavier than you expected. You kept showing up anyway, and that counts. Nothing here is a diagnosis. Stay with what you actually felt, not what you think you were supposed to feel. If the next hour is only about getting through it, that is still a real step. You can say more when you are ready, or sit with this for a while.'

async function installVoiceMocks(page, { user = null, reply = 'I hear you.' } = {}) {
  await page.addInitScript(() => {
    class MockSpeechRecognition {
      constructor() {
        this.lang = ''
        this.continuous = false
        this.interimResults = false
        this.maxAlternatives = 1
        this.onresult = null
        this.onerror = null
        this.onend = null
        window.__parleSpeech = this
      }
      start() {
        window.__parleSpeechStarted = true
        queueMicrotask(() => {
          this.onstart?.()
        })
      }
      stop() {
        window.__parleSpeechStopped = true
      }
      abort() {
        this.stop()
      }
    }
    window.SpeechRecognition = MockSpeechRecognition
    window.webkitSpeechRecognition = MockSpeechRecognition
    navigator.mediaDevices = navigator.mediaDevices || {}
    navigator.mediaDevices.getUserMedia = async () => {
      throw new Error('browser-stt-skips-getUserMedia')
    }
  })
  await page.route('**/api/voice/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        enabled: false,
        provider: 'browser',
        disclosure:
          'Your browser may send audio to transcribe speech. parlé does not save recordings. Crisis help starts after you send.',
      }),
    }),
  )
  await page.route('**/api/chat/v2-status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({
        ui: true,
        api: true,
        writes: true,
        frozen: false,
        generationReadOnly: false,
      }),
    }),
  )
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ user }),
    }),
  )
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 20 }),
    }),
  )
  const sse = `data: ${JSON.stringify({ delta: reply, done: true, reply })}\n\n`
  await page.route('**/api/chat/guest-send', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse }),
  )
  await page.route('**/api/chat/send', (route) =>
    route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse }),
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
  if (user) {
    await page.route('**/api/user/settings', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          memory_enabled: true,
          personalisation_enabled: true,
          preferred_name: 'p35b',
        }),
      }),
    )
    await page.route('**/api/user/living-profile', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ groups: [] }),
      }),
    )
    await page.route('**/api/user/last-session-summary', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summary: null }),
      }),
    )
    await page.route('**/api/chat/context', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          memory_enabled: true,
          personalisation_enabled: true,
          has_last_session_summary: false,
        }),
      }),
    )
  }
}

async function acceptGuestTerms(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ state: 'visible', timeout: 8_000 })
    await gotIt.click()
  } catch {
    /* already accepted */
  }
}

async function emitSpeech(page, parts) {
  await page.evaluate((items) => {
    const rec = window.__parleSpeech
    if (!rec || typeof rec.onresult !== 'function') return
    const results = items.map((item) => {
      const row = [{ transcript: item.text }]
      row.isFinal = Boolean(item.final)
      return row
    })
    rec.onresult({ resultIndex: 0, results })
  }, parts)
}

async function openNewChat(page) {
  const newChat = page.getByRole('button', { name: /new chat/i }).first()
  if (!(await newChat.isVisible().catch(() => false))) {
    const menu = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    if (await menu.isVisible().catch(() => false)) await menu.click()
  }
  await newChat.click()
}

async function endSpeech(page) {
  await page.evaluate(() => {
    if (typeof window.__parleSpeech?.onend === 'function') window.__parleSpeech.onend()
  })
}

async function startListening(page) {
  const wave = page.getByTestId('parle-voice-wave')
  await expect(wave).toBeVisible({ timeout: 20_000 })
  await expect(wave).toBeEnabled()
  await wave.click()
  await expect(page.getByText("I'm listening.")).toBeVisible({ timeout: 10_000 })
}

async function finishToReview(page) {
  const done = page.getByRole('button', { name: 'Done' })
  await done.scrollIntoViewIfNeeded()
  await expect(done).toBeEnabled({ timeout: 8_000 })
  await done.click()
  await endSpeech(page)
  await expect(page.getByRole('textbox', { name: 'Edit your message' })).toBeVisible({
    timeout: 8_000,
  })
}

async function shot(page, name) {
  fs.mkdirSync(SHOT_DIR, { recursive: true })
  await page.screenshot({
    path: path.join(SHOT_DIR, `${name}.png`),
    fullPage: false,
  })
}

test.describe('P3.5b voice lifecycle', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(45_000)

  test('conversation switch during recording returns home without sending', async ({ page }) => {
    const transcribe = []
    await installVoiceMocks(page)
    await page.route('**/api/voice/transcribe', (route) => {
      transcribe.push(route.request().url())
      return route.fulfill({ status: 403, body: '{}' })
    })
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'do not send this switch', final: true }])
    await openNewChat(page)
    await expect(page.getByTestId('parle-voice-wave')).toBeVisible({ timeout: 8_000 })
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
    expect(transcribe).toEqual([])
  })

  test('conversation switch during finalization does not auto-send', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'closing then switch', final: true }])
    await page.getByRole('button', { name: 'Done' }).click()
    await openNewChat(page)
    await endSpeech(page)
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
  })

  test('late recognition after cancel cannot rewrite the restored draft', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('kept typed draft')
    await startListening(page)
    await emitSpeech(page, [{ text: 'should vanish', final: true }])
    await page.getByRole('button', { name: 'Cancel' }).click()
    await emitSpeech(page, [{ text: 'late callback', final: true }])
    await endSpeech(page)
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toHaveValue('kept typed draft')
    await expect(page.getByText('late callback')).toHaveCount(0)
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
  })

  test('leaving the recording surface stops the mock engine', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await expect.poll(async () => page.evaluate(() => Boolean(window.__parleSpeechStarted))).toBeTruthy()
    await openNewChat(page)
    await expect.poll(async () => page.evaluate(() => Boolean(window.__parleSpeechStopped))).toBeTruthy()
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
  })

  test('permission denial with a typed draft restores typing', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('keep this draft')
    await startListening(page)
    await page.evaluate(() => {
      window.__parleSpeech.onerror({ error: 'not-allowed' })
    })
    await expect(page.getByText(/Microphone access needed/i).first()).toBeVisible()
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toHaveValue('keep this draft')
  })

  test('unexpected recognition end does not send', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'still here after silence', final: true }])
    await endSpeech(page)
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
    await expect(page.getByText("I'm listening.")).toBeVisible()
  })

  test('Chat to Focus during recording keeps the capture unsent', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('seed the thread')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.locator('.parle-canvas-user__panel').getByText('seed the thread')).toBeVisible({
      timeout: 15_000,
    })
    await page.getByRole('button', { name: 'Start voice message' }).click()
    await expect(page.getByText("I'm listening.")).toBeVisible()
    await emitSpeech(page, [{ text: 'focus while recording', final: true }])
    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
    await expect(page.locator('.parle-canvas-user__panel').getByText('focus while recording')).toHaveCount(0)
    await expect(page.getByText("I'm listening.")).toBeVisible()
  })

  test('authenticated composer can record and review', async ({ page }) => {
    await installVoiceMocks(page, {
      user: { id: '00000000-0000-4000-8000-000000000001', email: 'p35b@parle.test', email_verified: true },
    })
    await page.goto('/chat')
    await startListening(page)
    await emitSpeech(page, [{ text: 'authed voice draft', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue('authed voice draft')
    const settings = page.getByRole('button', { name: 'Settings' })
    if (!(await settings.isVisible().catch(() => false))) {
      await page.getByRole('button', { name: /open sidebar|open chat menu/i }).first().click()
    }
    await settings.click()
    await expect(page.getByText(/Remember my conversations/i)).toBeVisible()
  })

  test('Focus streams a long reply and Moments stay available', async ({ page }) => {
    await installVoiceMocks(page, { reply: LONG_REPLY })
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('I felt small tonight')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/I hear that tonight felt heavier/)).toBeVisible({ timeout: 15_000 })
    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
    await expect(page.getByText(/Exchange 1 of 1/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Save to Moments' })).toBeVisible()
    await page.getByRole('button', { name: 'Save to Moments' }).click()
    await expect(page.getByText(/Kept in Moments|Saved to Moments/i)).toBeVisible({ timeout: 8_000 })
  })

  test('guest memory settings stay reachable as a sign-in path', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    const menu = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    if (await menu.isVisible().catch(() => false)) {
      await menu.click()
    }
    await page.getByRole('button', { name: 'Log in' }).first().click()
    await expect(page).toHaveURL(/login/i)
  })
})

test.describe('P3.5b unsupported typing fallback', () => {
  test.use({ storageState: { cookies: [], origins: [] } })

  test('unsupported browser keeps typing available', async ({ page }) => {
    await page.addInitScript(() => {
      delete window.SpeechRecognition
      delete window.webkitSpeechRecognition
    })
    await page.route('**/api/voice/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: false, provider: 'browser', disclosure: 'n/a' }),
      }),
    )
    await page.route('**/api/chat/v2-status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ui: true, api: true, writes: true, frozen: false, generationReadOnly: false }),
      }),
    )
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: null }) }),
    )
    await page.goto('/chat')
    await acceptGuestTerms(page)
    const composer = page.getByPlaceholder("Or write what's on your mind...")
    await expect(composer).toBeVisible()
    await composer.fill('I can still type this')
    await expect(composer).toHaveValue('I can still type this')
  })
})

test.describe('P3.5b screenshots', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(60_000)

  test('capture required voice surfaces', async ({ page }, testInfo) => {
    const transcribe = []
    await installVoiceMocks(page, { reply: LONG_REPLY })
    await page.route('**/api/voice/transcribe', (route) => {
      transcribe.push(route.request().url())
      return route.fulfill({ status: 403, body: '{}' })
    })
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await expect(page.getByTestId('parle-voice-wave')).toBeVisible({ timeout: 20_000 })
    await shot(page, `${prefix}-01-idle-composer`)

    await startListening(page)
    await emitSpeech(page, [{ text: 'I felt small tonight', final: false }])
    await shot(page, `${prefix}-02-active-listening`)

    await emitSpeech(page, [{ text: 'I felt small tonight', final: true }])
    await finishToReview(page)
    await shot(page, `${prefix}-03-transcript-review`)

    if (prefix === 'desktop') {
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page.getByText(/I hear that tonight felt heavier/)).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 2_000 }).catch(() => null)
      await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
      await expect(page.getByText(/Exchange 1 of 1/)).toBeVisible()
      await shot(page, 'desktop-04-focus-long-response')
    }

    if (prefix === 'mobile') {
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page.getByText(/I hear that tonight felt heavier/)).toBeVisible({ timeout: 15_000 })
      await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 2_000 }).catch(() => null)
      await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
      await expect(page.getByText(/Exchange 1 of 1/)).toBeVisible()
      await shot(page, 'mobile-04-focus')
      await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Chat' }).click()
      await page.getByRole('button', { name: 'Start voice message' }).click()
      await expect(page.getByText("I'm listening.")).toBeVisible()
      await page.evaluate(() => {
        window.__parleSpeech.onerror({ error: 'not-allowed' })
      })
      await expect(page.getByText(/Microphone access needed/i).first()).toBeVisible()
      await shot(page, 'mobile-05-permission-denied')
    }

    expect(transcribe).toEqual([])
  })
})

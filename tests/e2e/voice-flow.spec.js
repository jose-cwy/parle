const { test, expect } = require('@playwright/test')

test.skip(
  /parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''),
  'voice flow tests stay off production',
)

async function installVoiceMocks(page) {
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
      body: JSON.stringify({ user: null }),
    }),
  )
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 20 }),
    }),
  )
  await page.route('**/api/chat/guest-send', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ delta: 'I hear you.', done: true, reply: 'I hear you.' })}\n\n`,
    }),
  )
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
    const results = items.map((item) => {
      const row = [{ transcript: item.text }]
      row.isFinal = Boolean(item.final)
      return row
    })
    rec.onresult({ resultIndex: 0, results })
  }, parts)
}

async function endSpeech(page) {
  await page.evaluate(() => {
    window.__parleSpeech?.onend?.()
  })
}

async function startListening(page) {
  const wave = page.getByTestId('parle-voice-wave')
  await expect(wave).toBeVisible({ timeout: 20_000 })
  await expect(wave).toBeEnabled()
  await wave.click()
  await expect(page.getByRole('heading', { name: "I'm listening." })).toBeVisible({ timeout: 10_000 })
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

test.describe('Voice recording flow', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(45_000)

  test('Done after delayed finals opens review instead of resetting home', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)

    await emitSpeech(page, [{ text: 'I thought I was', final: false }])
    await page.getByRole('button', { name: 'Done' }).click()
    await page.waitForTimeout(200)
    await emitSpeech(page, [{ text: 'I thought I was doing better', final: true }])
    await endSpeech(page)

    await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible({ timeout: 8_000 })
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'I thought I was doing better',
    )
    await expect(page.getByRole('heading', { name: 'How are you doing?' })).toHaveCount(0)
    await expect(page).toHaveURL(/\/chat/)
  })

  test('first short recording reaches review', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'hi', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue('hi')
  })

  test('cumulative recognition events do not duplicate overlapping phrases', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'I miss them', final: true }])
    await emitSpeech(page, [
      { text: 'I miss them', final: true },
      { text: ' tonight', final: false },
    ])
    await emitSpeech(page, [{ text: 'I miss them tonight', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'I miss them tonight',
    )
  })

  test('silence then continued speech keeps earlier finals', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'after the quiet', final: true }])
    await endSpeech(page)
    await emitSpeech(page, [{ text: 'I kept going', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'after the quiet I kept going',
    )
  })

  test('empty Done stays on review with recovery copy', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await page.getByRole('button', { name: 'Done' }).click()
    await endSpeech(page)
    await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible({ timeout: 8_000 })
    await expect(page.getByText(/Nothing was captured/i)).toBeVisible()
    await expect(page.getByRole('heading', { name: 'How are you doing?' })).toHaveCount(0)
  })

  test('pause and resume keep the draft then append new speech', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'first part', final: true }])
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
    await page.getByRole('button', { name: 'Resume', exact: true }).click()
    await expect(page.getByRole('heading', { name: "I'm listening." })).toBeVisible()
    await emitSpeech(page, [{ text: 'second part', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'first part second part',
    )
  })

  test('edit then continue talking appends to the edited transcript', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'original take', final: true }])
    await finishToReview(page)
    const editor = page.getByRole('textbox', { name: 'Edit your message' })
    await editor.fill('edited take')
    await page.getByRole('button', { name: 'Record again' }).click()
    await expect(page.getByRole('heading', { name: "I'm listening." })).toBeVisible()
    await emitSpeech(page, [{ text: 'and more', final: true }])
    await finishToReview(page)
    await expect(editor).toHaveValue('edited take and more')
  })

  test('cancel restores the previous typed draft', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('typed draft')
    await startListening(page)
    await emitSpeech(page, [{ text: 'should vanish', final: true }])
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('heading', { name: /on your mind|How are you doing/i })).toBeVisible()
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toHaveValue('typed draft')
  })

  test('microphone permission denial stays recoverable', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await page.evaluate(() => {
      window.__parleSpeech.onerror({ error: 'not-allowed' })
    })
    await expect(page.getByText(/Microphone access needed/i).first()).toBeVisible()
  })

  test('recognition error after speech keeps the draft in review', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'keep these words', final: true }])
    await page.evaluate(() => {
      window.__parleSpeech.onerror({ error: 'network' })
    })
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'keep these words',
    )
  })

  test('voice then typing then voice keeps the composer usable', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'voice one', final: true }])
    await finishToReview(page)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.locator('.parle-canvas-user__panel').getByText('voice one')).toBeVisible({
      timeout: 15_000,
    })
    await page.getByPlaceholder("Or write what's on your mind...").fill('typed follow up')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('typed follow up')).toBeVisible()
    await page.getByRole('button', { name: 'Start voice message' }).click()
    await expect(page.getByText("I'm listening.")).toBeVisible()
  })

  test('three consecutive voice messages stay independent', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    const lines = ['first voice', 'second voice', 'third voice']
    for (const [index, line] of lines.entries()) {
      if (index === 0) {
        await startListening(page)
      } else {
        await page.getByRole('button', { name: 'Start voice message' }).click()
        await expect(page.getByText("I'm listening.")).toBeVisible()
      }
      await emitSpeech(page, [{ text: line, final: true }])
      await finishToReview(page)
      await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 1_000 }).catch(() => null)
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await expect(page.locator('.parle-canvas-user__panel').getByText(line)).toBeVisible({
        timeout: 15_000,
      })
      await expect(page.getByText('I hear you.').first()).toBeVisible()
    }
  })

  test('recognized speech is never auto-sent and paid transcribe is not called', async ({ page }) => {
    const transcribe = []
    await installVoiceMocks(page)
    await page.route('**/api/voice/transcribe', (route) => {
      transcribe.push(route.request().url())
      return route.fulfill({ status: 403, contentType: 'application/json', body: '{"error":"disabled"}' })
    })
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'do not auto send this', final: true }])
    await expect(page.getByText('do not auto send this')).toBeVisible()
    await expect(page.locator('.parle-canvas-user__panel')).toHaveCount(0)
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue(
      'do not auto send this',
    )
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible()
    expect(transcribe).toEqual([])
  })

  test('Chat and Focus share the same draft and conversation', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'focus continuity', final: true }])
    await finishToReview(page)
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.locator('.parle-canvas-user__panel').getByText('focus continuity')).toBeVisible({
      timeout: 15_000,
    })
    await page.getByPlaceholder("Or write what's on your mind...").fill('unsent focus draft')
    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
    await expect(page.getByText(/Exchange 1 of 1/)).toBeVisible()
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toHaveValue('unsent focus draft')
    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Chat' }).click()
    await expect(page.locator('.parle-canvas-user__panel').getByText('focus continuity')).toBeVisible()
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toHaveValue('unsent focus draft')
  })

  test('new chat during recording returns to a recoverable home', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'unsent recording', final: true }])
    const newChat = page.getByRole('button', { name: /new chat/i }).first()
    if (await newChat.isVisible()) {
      await newChat.click()
    }
    await expect(page.getByTestId('parle-voice-wave')).toBeVisible({ timeout: 8_000 })
  })
})

test.describe('Voice recording flow mobile', () => {
  test.use({
    storageState: { cookies: [], origins: [] },
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  })
  test.setTimeout(45_000)

  test('mobile empty chat can record and review', async ({ page }) => {
    await installVoiceMocks(page)
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await startListening(page)
    await emitSpeech(page, [{ text: 'mobile draft', final: true }])
    await finishToReview(page)
    await expect(page.getByRole('textbox', { name: 'Edit your message' })).toHaveValue('mobile draft')
    await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible()
  })
})

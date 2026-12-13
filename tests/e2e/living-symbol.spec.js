const { test, expect } = require('@playwright/test')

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

async function mockGuest(page) {
  await page.route('**/api/auth/me', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: null }) }),
  )
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ remaining: 20 }) }),
  )
  await page.route('**/api/chat/guest-send', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ delta: 'I am here with you.', done: true, reply: 'I am here with you.' })}\n\n`,
    }),
  )
}

test.describe('Living Symbol chatbot', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(45_000)

  test('dark homepage uses the circular symbol, not a waveform', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.addInitScript(() => localStorage.setItem('parle.theme', 'dark'))
    await page.goto('/chat')
    await dismissTips(page)
    await expect(page.getByText('A space that listens')).toHaveCount(0)
    await expect(page.getByRole('heading', { name: "What's on your mind?" })).toBeVisible()
    await expect(page.getByText('Tap to speak')).toBeVisible()
    await expect(page.getByTestId('parle-voice-wave')).toBeVisible()
    await expect(page.locator('.parle-flow-wave')).toHaveCount(0)
    const symbolWidth = await page.getByTestId('parle-voice-wave').evaluate((el) => el.getBoundingClientRect().width)
    if (testInfo.project.name === 'chromium') {
      expect(symbolWidth).toBeGreaterThanOrEqual(205)
      expect(symbolWidth).toBeLessThanOrEqual(230)
    } else {
      expect(symbolWidth).toBeGreaterThanOrEqual(150)
      expect(symbolWidth).toBeLessThanOrEqual(210)
    }
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toBeVisible()
    const bg = await page.locator('.parle-chat-layout--canvas').evaluate((el) => getComputedStyle(el).backgroundColor)
    expect(bg).toBe('rgb(25, 25, 31)')
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-home-dark.png` })
  })

  test('mode panel lists six quiet rows', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.addInitScript(() => localStorage.setItem('parle.theme', 'dark'))
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByRole('button', { name: /Conversation mode/ }).click()
    await expect(page.getByText('How can I help?')).toBeVisible()
    const panelBox = await page.locator('.parle-mode-panel').boundingBox()
    const viewport = page.viewportSize()
    expect(panelBox).toBeTruthy()
    expect(panelBox.x).toBeGreaterThanOrEqual(-1)
    expect(panelBox.y).toBeGreaterThanOrEqual(-1)
    expect(panelBox.x + panelBox.width).toBeLessThanOrEqual((viewport?.width || 1280) + 8)
    expect(panelBox.y + panelBox.height).toBeLessThanOrEqual((viewport?.height || 720) + 8)
    await expect(page.getByRole('option', { name: /Emotional Support/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /Logical Advice/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /Just Vent/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /Cross-Mode/ })).toBeVisible()
    await expect(page.getByRole('option', { name: /Stop me from reaching out/ })).toHaveCount(0)
    await expect(page.getByRole('option', { name: /Let's just talk/ })).toHaveCount(0)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-modes.png` })
    await page.getByRole('option', { name: /Emotional Support/ }).click()
    await expect(page.getByRole('button', { name: /Conversation mode: Emotional Support/ })).toBeVisible()
  })

  test('chat and focus use the living symbol, not a waveform', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.addInitScript(() => localStorage.setItem('parle.theme', 'dark'))
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('I miss them tonight')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('I am here with you.').first()).toBeVisible({ timeout: 15_000 })
    const skip = page.getByRole('button', { name: /Skip onboarding/i })
    if (await skip.isVisible().catch(() => false)) {
      await skip.click()
    }
    await expect(page.locator('.parle-flow-wave')).toHaveCount(0)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-chat.png` })
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.locator('.parle-canvas-focus')).toBeVisible()
    await expect(page.locator('.parle-flow-wave')).toHaveCount(0)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-focus.png` })
  })

  test('recording and review restore the stationary symbol', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.addInitScript(() => {
      class MockSpeechRecognition {
        constructor() {
          this.onresult = null
          this.onerror = null
          this.onend = null
          window.__parleSpeech = this
        }
        start() {}
        stop() {}
        abort() {}
      }
      window.SpeechRecognition = MockSpeechRecognition
      window.webkitSpeechRecognition = MockSpeechRecognition
    })
    await page.route('**/api/voice/status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ enabled: false, provider: 'browser', disclosure: 'Your browser may send audio to transcribe speech.' }),
      }),
    )
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByTestId('parle-voice-wave').click()
    await expect(page.getByRole('heading', { name: "I'm listening." })).toBeVisible()
    await expect(page.locator('.parle-living-symbol--listening')).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-recording.png` })
    await page.getByRole('button', { name: 'Pause', exact: true }).click()
    await expect(page.getByRole('heading', { name: 'Paused' })).toBeVisible()
    await page.getByRole('button', { name: 'Resume', exact: true }).click()
    await page.evaluate(() => {
      const rec = window.__parleSpeech
      const row = [{ transcript: 'hold this' }]
      row.isFinal = true
      rec.onresult({ resultIndex: 0, results: [row] })
    })
    await page.getByRole('button', { name: 'Done' }).click()
    await page.evaluate(() => window.__parleSpeech?.onend?.())
    await expect(page.getByRole('heading', { name: 'Your message' })).toBeVisible()
    await expect(page.getByText('Edit before sending.')).toBeVisible()
    await expect(page.locator('.parle-living-symbol--review')).toBeVisible()
    await expect(page.locator('.parle-voice-review__editor')).toBeVisible()
    await expect(page.locator('.parle-voice-review__editor-bar').getByRole('button', { name: /Conversation mode/ })).toBeVisible()
    await expect(page.locator('.parle-voice-review__actions').getByRole('button', { name: /Conversation mode/ })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Record again' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Cancel' })).toBeVisible()
    const send = page.locator('.parle-voice-review__actions').getByRole('button', { name: 'Send' })
    await expect(send).toBeEnabled()
    await page.getByLabel('Edit your message').fill('')
    await expect(send).toBeDisabled()
    await page.getByLabel('Edit your message').fill('hold this')
    await expect(send).toBeEnabled()
    await expect(page.locator('.parle-chat-sidebar__nav-rule')).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-review.png` })
  })

  test('chatbot stays dark-only without an appearance toggle', async ({ page }) => {
    await mockGuest(page)
    await page.addInitScript(() => localStorage.setItem('parle.theme', 'light'))
    await page.goto('/chat')
    await dismissTips(page)
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark')
    await expect(page.getByRole('button', { name: 'Light' })).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'System' })).toHaveCount(0)
  })

  test('mobile homepage keeps the composer reachable', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.setViewportSize({ width: 390, height: 844 })
    await page.addInitScript(() => localStorage.setItem('parle.theme', 'dark'))
    await page.goto('/chat')
    await dismissTips(page)
    await expect(page.getByTestId('parle-voice-wave')).toBeVisible()
    await expect(page.getByPlaceholder("Or write what's on your mind...")).toBeVisible()
    await expect(page.getByRole('button', { name: 'Send', exact: true })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-living-home-mobile.png` })
  })
})

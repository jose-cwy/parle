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

async function openSidebar(page) {
  if ((page.viewportSize()?.width || 1200) >= 768) return
  const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
  await expect(toggle).toBeVisible({ timeout: 15_000 })
  await toggle.click()
  await expect(page.locator('.parle-chat-sidebar--open, [aria-label="Chat sidebar"]').first()).toBeVisible()
}

async function skipOnboarding(page) {
  const skip = page.getByRole('button', { name: /Skip onboarding/i })
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
  }
}

function mockGuest(page, { delayMs = 0, reply = 'I am here with you.' } = {}) {
  return Promise.all([
    page.route('**/api/auth/me', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: null }) }),
    ),
    page.route('**/api/chat/guest-send', async (route) => {
      if (delayMs) await new Promise((resolve) => setTimeout(resolve, delayMs))
      await route.fulfill({
        status: 200,
        contentType: 'text/event-stream',
        body: `data: ${JSON.stringify({ delta: reply, done: true, reply })}\n\n`,
      })
    }),
    page.route('**/api/chat/guest-usage', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ remaining: 40, limit: 40 }),
      }),
    ),
  ])
}

test.describe('Parlé Canvas views', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(45_000)

  test('guest conversation renders Canvas chrome, not legacy bubbles', async ({ page }) => {
    await mockGuest(page)
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('I miss them tonight')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('I miss them tonight').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Chat', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Explore conversation' })).toBeVisible()
    await expect(page.locator('.parle-canvas-user__panel')).toBeVisible()
    await expect(page.locator('.parle-chat-msg__bubble--user')).toHaveCount(0)
    await expect(page.getByRole('button', { name: 'Save to Moments' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy reply' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Response preferences' })).toBeVisible()
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.getByText('I miss them tonight').first()).toBeVisible()
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await expect(page.getByText('I am here with you.').first()).toBeVisible()
    await page.screenshot({ path: 'docs/canvas-screenshots/desktop-chat.png' })
  })

  test('guest can save and remove a Moment', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.goto('/chat')
    await dismissTips(page)
    await skipOnboarding(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('Hold this line')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('I am here with you.').first()).toBeVisible({ timeout: 15_000 })
    await skipOnboarding(page)
    await page.getByRole('button', { name: 'Save to Moments' }).click()
    await expect(page.getByText(/Kept in Moments|Saved to Moments/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove from Moments' })).toBeVisible()
    await page.getByRole('button', { name: 'Remove from Moments' }).click()
    await expect(page.getByText('Removed from Moments')).toBeVisible()
    await page.getByRole('button', { name: 'Save to Moments' }).click()
    await page.goto('/moments')
    await expect(page.locator('.parle-chat-layout--canvas')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Moments', exact: true })).toBeVisible()
    await expect(page.getByText(/private collection of lines that helped|Words worth keeping/i)).toBeVisible()
    if (testInfo.project.name !== 'mobile') {
      await expect(page.getByRole('button', { name: 'Moments' })).toBeVisible()
    }
    await expect(page.getByText('I am here with you.')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Return to conversation' })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-moments-saved.png` })
    await page.getByRole('button', { name: 'Copy' }).click()
    await page.getByRole('button', { name: 'Remove Moment' }).click()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(page.getByText('I am here with you.')).toHaveCount(0)
    await expect(page.getByText(/Nothing kept yet|No Moments yet/i)).toBeVisible()
  })

  test('Moments uses the Canvas shell without a second header', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.goto('/moments')
    await expect(page.locator('.parle-chat-layout--canvas')).toBeVisible()
    await expect(page.getByRole('heading', { name: 'Moments', exact: true })).toBeVisible()
    await expect(page.getByText(/private collection of lines that helped|Words worth keeping/i)).toBeVisible()
    await expect(page.getByText(/Nothing kept yet|No Moments yet/i)).toBeVisible()
    await expect(page.getByText(/Nothing is saved automatically|Save a response to find it here/i)).toBeVisible()
    await expect(page.getByText('Back to chat')).toHaveCount(0)
    if (testInfo.project.name !== 'mobile') {
      await expect(page.locator('.parle-chat-sidebar')).toBeVisible()
    } else {
      await expect(page.locator('.parle-chat-sidebar')).toBeAttached()
    }
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
    expect(overflow).toBeLessThanOrEqual(2)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-moments-empty.png` })
  })

  test('authenticated shell still uses Canvas layout', async ({ page }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: {
            id: 'u1',
            email: 'founder@parle.test',
            preferred_name: 'Founder',
            preferred_name_source: 'settings',
            emailVerified: true,
          },
        }),
      }),
    )
    await page.route('**/api/chat/v2-status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ui: false, writes: false, generationReadOnly: false }),
      }),
    )
    await page.route('**/api/conversations/legacy', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
      }),
    )
    await page.route('**/api/conversations', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversations: [] }) }),
    )
    await page.goto('/chat', { waitUntil: 'domcontentloaded' })
    await dismissTips(page)
    if ((page.viewportSize()?.width || 1280) < 768) await openSidebar(page)
    await expect(page.locator('.parle-chat-layout--canvas')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Moments' })).toBeVisible()
    await expect(page.locator('.parle-chat-sidebar__account-name')).toContainText('Founder')
  })

  test('guest sidebar uses short copy and privacy popover', async ({ page }, testInfo) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ user: null }) }),
    )
    await page.goto('/chat')
    await dismissTips(page)
    await openSidebar(page)
    const footer = page.locator('.parle-chat-sidebar__footer')
    await expect(footer.getByText('Guest mode')).toBeVisible()
    const alignment = await page.evaluate(() => {
      const bar = document.querySelector('.parle-chat-sidebar__guest-bar')
      const foot = document.querySelector('.parle-chat-sidebar__footer')
      const br = bar.getBoundingClientRect()
      const fr = foot.getBoundingClientRect()
      return Math.abs((br.left + br.width / 2) - (fr.left + fr.width / 2))
    })
    expect(alignment).toBeLessThan(10)
    await footer.getByRole('button', { name: 'Privacy and safety details' }).click()
    const dialog = page.getByRole('dialog', { name: 'Privacy and safety' })
    await expect(dialog).toContainText('Your privacy')
    await expect(dialog).toContainText('Safety')
    await expect(dialog).toContainText('this browser')
    await expect(dialog).toContainText('AI provider')
    await expect(dialog).toContainText('not synced')
    await expect(dialog).toContainText('not an emergency or crisis service')
    await expect(dialog).toContainText('995')
    const box = await dialog.boundingBox()
    const viewport = page.viewportSize()
    expect(box).toBeTruthy()
    expect(box.x).toBeGreaterThanOrEqual(-1)
    expect(box.y).toBeGreaterThanOrEqual(-1)
    expect(box.x + box.width).toBeLessThanOrEqual((viewport?.width || 1280) + 8)
    expect(box.y + box.height).toBeLessThanOrEqual((viewport?.height || 720) + 8)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-privacy-popover.png` })
    await page.keyboard.press('Escape')
    await expect(dialog).toHaveCount(0)
    await footer.getByRole('button', { name: 'Privacy and safety details' }).click()
    await expect(dialog).toBeVisible()
    if (testInfo.project.name === 'mobile') {
      await page.locator('.parle-privacy-space__backdrop').click({ position: { x: 48, y: 28 } })
    } else {
      await page.mouse.click(720, 64)
    }
    await expect(dialog).toHaveCount(0)
    await expect(footer.getByRole('button', { name: 'Log in' })).toBeVisible()
    await expect(footer.getByRole('button', { name: 'Sign up' })).toBeVisible()
  })

  test('rename input stays readable on the Canvas sidebar', async ({ page }) => {
    await mockGuest(page)
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('Rename me')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await openSidebar(page)
    await expect(page.locator('.parle-chat-sidebar__session-btn').first()).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: /Rename / }).evaluate((el) => el.click())
    const input = page.locator('.parle-chat-sidebar__rename-input')
    await expect(input).toBeVisible()
    const styles = await input.evaluate((el) => {
      const cs = getComputedStyle(el)
      return { bg: cs.backgroundColor, color: cs.color }
    })
    expect(styles.bg).toBe('rgb(38, 38, 46)')
    expect(styles.color).toBe('rgb(241, 239, 245)')
    await input.fill('Kept title')
    await input.press('Enter')
    await expect(page.locator('.parle-chat-sidebar__session-btn', { hasText: 'Kept title' })).toBeVisible()
  })

  test('thinking wave is small and clears when the reply streams', async ({ page }) => {
    await mockGuest(page, { reply: 'I am here with you.' })
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('Are you there')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await skipOnboarding(page)
    await expect(page.getByText('I am here with you.').first()).toBeVisible({ timeout: 15_000 })
    await expect(page.locator('.parle-canvas-think')).toHaveCount(0)
    await expect(page.getByText('Thinking...')).toHaveCount(0)
    await expect(page.getByLabel('Generating a reply')).toHaveCount(0)
  })

  test('focus short view, explore chapters/threads, and delete without Moments', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('I miss them tonight')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('I am here with you.').first()).toBeVisible({ timeout: 15_000 })
    await skipOnboarding(page)
    await expect(page.getByRole('button', { name: 'Comfort first' })).toHaveCount(0)
    await expect(page.locator('.parle-chat-main__bottom-fixed')).toBeVisible()

    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.locator('.parle-chat-layout--sidebar-collapsed')).toBeVisible()
    await expect(page.getByText('Exchange 1 of 1')).toBeVisible()
    await expect(page.getByRole('button', { name: 'Previous exchange' })).toBeDisabled()
    await expect(page.getByRole('button', { name: 'Next exchange' })).toBeDisabled()
    await expect(page.getByText('You shared').first()).toBeVisible()
    await expect(page.locator('.parle-canvas-focus.is-short')).toBeVisible()
    await expect(page.locator('.parle-canvas-assistant--short .parle-living-symbol, .parle-canvas-assistant--short .parle-mark, .parle-canvas-assistant--short .parle-logo').first()).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-focus-short.png` })

    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await expect(page.getByText('I miss them tonight').first()).toBeVisible()

    await page.getByRole('button', { name: 'Explore conversation' }).click()
    await expect(page.getByRole('heading', { name: 'Explore' })).toBeVisible()
    await expect(page.getByText('Find and revisit what matters to you.')).toBeVisible()
    const stage = page.locator('.parle-canvas-stage.has-explore')
    if (testInfo.project.name === 'chromium') {
      await expect(stage).toBeVisible()
      const widths = await page.evaluate(() => {
        const stageEl = document.querySelector('.parle-canvas-stage')
        const scroll = document.querySelector('.parle-chat-main__scroll')
        const explore = document.querySelector('.parle-canvas-explore')
        return {
          stage: stageEl?.getBoundingClientRect().width || 0,
          scroll: scroll?.getBoundingClientRect().width || 0,
          explore: explore?.getBoundingClientRect().width || 0,
        }
      })
      expect(widths.explore).toBeGreaterThan(300)
      expect(widths.scroll).toBeLessThan(widths.stage)
      expect(widths.scroll + widths.explore).toBeGreaterThan(widths.stage - 24)
    }
    await expect(page.getByRole('button', { name: /Today/ })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-explore-chapters.png` })

    await page.getByRole('tab', { name: 'Threads' }).click()
    await expect(page.getByRole('button', { name: '+ New thread' })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-explore-threads.png` })
    await page.getByRole('button', { name: '+ New thread' }).click()
    await page.getByPlaceholder('e.g. Work, family, us').fill('Us')
    const createBtn = page.getByRole('button', { name: 'Create thread' })
    await expect(createBtn).toBeDisabled()
    await page.locator('.parle-canvas-thread-form__choices label').first().click({ force: true })
    await expect(page.getByText('1 message selected')).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-thread-create.png` })
    await createBtn.click()
    const threadCard = page.locator('.parle-canvas-thread').filter({ hasText: 'Us' })
    await expect(threadCard).toBeVisible()
    await threadCard.locator('.parle-canvas-thread__toggle').click()
    await page.getByRole('button', { name: /I miss them tonight|I am here with you/ }).first().click()
    await expect(page.locator('.parle-chat-msg.is-highlight, .is-highlight')).toBeVisible({ timeout: 5_000 })
    await page.getByRole('button', { name: 'Close exploration' }).click()

    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).click()
    await expect(page.getByRole('dialog', { name: 'Delete conversation?' })).toBeVisible()
    await expect(page.getByText(/removed from this browser/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Keep my Moments' })).toHaveCount(0)
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-delete-no-moments.png` })
    await page.getByRole('button', { name: 'Cancel' }).click()
    await expect(page.getByRole('dialog', { name: 'Delete conversation?' })).toHaveCount(0)
    await expect(page.getByText('I miss them tonight').first()).toBeVisible()
  })

  test('long focus keeps full editorial reading and delete with Moments choices', async ({ page }, testInfo) => {
    const longReply = Array.from({ length: 36 }, () => 'READING_COLUMN_MARKER This is a longer reply meant for reading without shrinking.').join(' ')
    await mockGuest(page, { reply: longReply })
    await page.goto('/chat')
    await dismissTips(page)
    await page.getByPlaceholder("Or write what's on your mind...").fill('Tell me something I can sit with for a while')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('READING_COLUMN_MARKER').first()).toBeVisible({ timeout: 15_000 })
    await skipOnboarding(page)
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.locator('.parle-canvas-focus.is-long')).toBeVisible()
    await expect(page.locator('.parle-flow-wave--panel')).toHaveCount(0)
    const column = await page.locator('.parle-canvas-focus.is-long').evaluate((el) => el.getBoundingClientRect().width)
    if (testInfo.project.name === 'chromium') {
      expect(column).toBeGreaterThan(500)
      expect(column).toBeLessThanOrEqual(780)
    }
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-focus-long.png` })

    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await page.getByRole('button', { name: 'Save to Moments' }).click()
    await expect(page.getByText(/Kept in Moments|Saved to Moments/i)).toBeVisible()
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).click()
    await expect(page.getByText('1 saved Moment in this conversation.')).toBeVisible()
    await expect(page.getByRole('button', { name: /Delete conversation and Moments/ })).toBeVisible()
    await expect(page.getByRole('button', { name: /Keep my Moments/ })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-delete-with-moments.png` })
    await page.getByRole('button', { name: /Keep my Moments/ }).click()
    await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
    await expect(page.getByRole('dialog', { name: 'Delete conversation?' })).toHaveCount(0)
    await page.goto('/moments')
    await expect(page.locator('.parle-chat-layout--canvas')).toBeVisible()
    await expect(page.getByText('READING_COLUMN_MARKER').first()).toBeVisible()
    await expect(page.getByRole('link', { name: 'Return to conversation' })).toHaveCount(0)
    await expect(page.getByText(/Kept without the original conversation|Original conversation deleted/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-moments-card.png` })
  })

  test('kept Moment hides return without a live conversation', async ({ page }, testInfo) => {
    await mockGuest(page)
    await page.addInitScript(() => {
      window.localStorage.setItem('parle.moments.guest.v1', JSON.stringify([{
        id: 'guest-kept-1',
        text: 'Kept after the chat was deleted',
        conversationId: null,
        conversationAvailable: false,
        createdAt: new Date().toISOString(),
      }]))
    })
    await page.goto('/moments')
    await expect(page.getByText('Kept after the chat was deleted')).toBeVisible()
    await expect(page.getByRole('link', { name: 'Return to conversation' })).toHaveCount(0)
    await expect(page.getByText(/Kept without the original conversation|Original conversation deleted/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Copy' })).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove' })).toBeVisible()
    await page.screenshot({ path: `docs/canvas-screenshots/${testInfo.project.name}-moments-kept.png` })
  })

  test('failed authenticated deletion stays open with an error', async ({ page }) => {
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ user: { id: 'u1', email: 'founder@parle.test', preferred_name: 'Founder' } }),
      }),
    )
    await page.route('**/api/chat/v2-status', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ ui: false, writes: true, generationReadOnly: false }),
      }),
    )
    await page.route('**/api/conversations/legacy', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
      }),
    )
    await page.route('**/api/moments/count**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ count: 0 }) }),
    )
    await page.route('**/api/conversations**', (route) => {
      const url = route.request().url()
      const method = route.request().method()
      if (url.includes('/legacy')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({ conversation: null, migration: { state: 'absent' } }),
        })
      }
      if (url.includes('c-fail') && method === 'PATCH') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
      }
      if (url.includes('c-fail')) {
        return route.fulfill({
          status: 200,
          contentType: 'application/json',
          body: JSON.stringify({
            conversation: { id: 'c-fail', title: 'A saved talk', mode_id: 'emotional' },
            messages: [
              { id: 'm1', role: 'user', text: 'hi', created_at: Date.now() },
              { id: 'm2', role: 'assistant', text: 'hello', created_at: Date.now() },
            ],
          }),
        })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          conversations: [{ id: 'c-fail', title: 'A saved talk', updatedAt: Date.now(), messageCount: 4 }],
        }),
      })
    })
    await page.goto('/chat', { waitUntil: 'domcontentloaded' })
    await dismissTips(page)
    const hello = page.getByText('hello').first()
    if (!(await hello.isVisible().catch(() => false))) {
      if ((page.viewportSize()?.width || 1280) < 768) await openSidebar(page)
      await page.getByRole('button', { name: 'A saved talk', exact: true }).click()
      const closer = page.getByRole('button', { name: 'Close sidebar' })
      if (await closer.isVisible().catch(() => false)) await closer.click()
    }
    await expect(hello).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).click()
    await expect(page.getByRole('dialog', { name: 'Delete conversation?' })).toBeVisible()
    await page.getByRole('button', { name: 'Delete conversation', exact: true }).click()
    await expect(page.locator('.parle-canvas-dialog [role="alert"]')).toContainText('Could not delete this conversation. Try again.')
    await expect(page.getByRole('dialog', { name: 'Delete conversation?' })).toBeVisible()
  })
})

const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P3.6 stays off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p36/screenshots')
const LONG =
  'You can miss someone and still know the relationship was not safe for you. Wanting them back does not mean you were wrong to leave. It means the bond was real. The work now is to keep the boundary you already named, even on the nights it feels lonely. That missing is allowed. It does not reopen the door you already closed.'

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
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

async function mockGuestChat(page, replies = [LONG]) {
  const queue = Array.isArray(replies) ? [...replies] : [replies]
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
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ remaining: 20 }) }),
  )
  await page.route('**/api/voice/status', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ enabled: false, provider: 'browser', disclosure: 'n/a' }),
    }),
  )
  await page.route('**/api/chat/guest-send', (route) => {
    const reply = queue.length > 1 ? queue.shift() : queue[0]
    const sse = `data: ${JSON.stringify({ delta: reply, done: true, reply })}\n\n`
    return route.fulfill({ status: 200, contentType: 'text/event-stream', body: sse })
  })
}

async function sendAndKeep(page, userText) {
  await page.getByPlaceholder("Or write what's on your mind...").fill(userText)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 2_000 }).catch(() => null)
  await expect(page.getByRole('button', { name: 'Save to Moments' })).toBeVisible({ timeout: 15_000 })
  await page.getByRole('button', { name: 'Save to Moments' }).click()
  await expect(page.getByText(/Kept in Moments|Kept this passage/i)).toBeVisible()
  await expect(page.getByRole('button', { name: 'Remove from Moments' })).toBeVisible()
}

test.describe('P3.6 Moments experience', () => {
  test.use({ storageState: { cookies: [], origins: [] } })
  test.setTimeout(60_000)

  test('save from Chat and Focus, prevent duplicate, revisit, expand, remove, empty, persist', async ({ page }, testInfo) => {
    const prefix = testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
    await mockGuestChat(page, [
      LONG,
      'That jealousy was information, not a verdict on your worth.',
    ])
    await page.goto('/moments')
    await acceptGuestTerms(page)
    await expect(page.getByText(/Nothing kept yet/i)).toBeVisible({ timeout: 20_000 })
    if (prefix === 'desktop') await shot(page, 'desktop-empty')
    if (prefix === 'mobile') await shot(page, 'mobile-empty')

    await page.goto('/chat')
    await acceptGuestTerms(page)
    await sendAndKeep(page, 'I keep wanting them back')
    if (prefix === 'desktop') await shot(page, 'desktop-save-chat')
    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Chat' }).click().catch(() => null)
    await page.getByPlaceholder("Or write what's on your mind...").fill('I felt jealous last night')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/jealousy was information/i)).toBeVisible({ timeout: 15_000 })
    await expect(page.getByRole('button', { name: 'Save to Moments' }).last()).toBeEnabled({ timeout: 15_000 })
    await page.getByRole('button', { name: 'Save to Moments' }).last().click()
    await expect(page.getByText(/Kept in Moments/i).first()).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove from Moments' })).toHaveCount(2)

    await page.getByRole('group', { name: 'Conversation view' }).getByRole('button', { name: 'Focus' }).click()
    await expect(page.getByText(/Exchange 2 of 2/)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Remove from Moments' })).toBeVisible()
    if (prefix === 'desktop') await shot(page, 'desktop-save-focus')

    await page.goto('/moments')
    await expect(page.getByText(/keep the boundary you already named/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Read all' })).toBeVisible()
    if (prefix === 'desktop') await shot(page, 'desktop-collection')
    if (prefix === 'mobile') await shot(page, 'mobile-collection')
    await page.getByRole('button', { name: 'Read all' }).click()
    await expect(page.getByText(/nights it feels lonely/i)).toBeVisible()
    if (prefix === 'desktop') await shot(page, 'desktop-expanded')
    if (prefix === 'mobile') await shot(page, 'mobile-expanded')

    await page.reload()
    await expect(page.getByText(/keep the boundary you already named/i)).toBeVisible()

    await page.getByRole('button', { name: 'Remove Moment' }).first().click()
    await expect(page.getByText('Remove this Moment?')).toBeVisible()
    if (prefix === 'mobile') await shot(page, 'mobile-remove')
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await page.getByRole('button', { name: 'Remove Moment' }).first().click()
    await page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(page.getByText(/Nothing kept yet/i)).toBeVisible()
  })

  test('guest keep-Moments on conversation delete still shows the kept line', async ({ page }) => {
    await mockGuestChat(page, ['A reminder that leaving was still allowed.'])
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await sendAndKeep(page, 'Was I allowed to leave')
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).first().click()
    await expect(page.getByRole('heading', { name: 'Delete conversation?' })).toBeVisible()
    await page.getByRole('button', { name: /Keep my Moments/i }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).last().click()
    await page.goto('/moments')
    await expect(page.getByText(/leaving was still allowed/i)).toBeVisible()
    await expect(page.getByText(/Kept without the original conversation/i)).toBeVisible()
  })

  test('guest delete conversation can also remove Moments', async ({ page }) => {
    await mockGuestChat(page, ['A reminder that leaving was still allowed.'])
    await page.goto('/chat')
    await acceptGuestTerms(page)
    await sendAndKeep(page, 'Was I allowed to leave')
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).first().click()
    await expect(page.getByRole('heading', { name: 'Delete conversation?' })).toBeVisible()
    await page.getByRole('button', { name: /Delete conversation and Moments/i }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).last().click()
    await page.goto('/moments')
    await expect(page.getByText(/Nothing kept yet/i)).toBeVisible()
  })

  test('untrusted Moment text renders as text', async ({ page }) => {
    await page.goto('/moments')
    await acceptGuestTerms(page)
    await page.evaluate(() => {
      localStorage.setItem(
        'parle.moments.guest.v1',
        JSON.stringify([
          {
            id: 'xss-1',
            text: '<img src=x onerror=window.__p36xss=1> not a script',
            source: 'response',
            createdAt: new Date().toISOString(),
            conversationAvailable: false,
          },
        ]),
      )
    })
    await page.reload()
    await expect(page.getByText(/not a script/)).toBeVisible()
    const injected = await page.evaluate(() => window.__p36xss)
    expect(injected).toBeUndefined()
  })
})

const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin } = require('./helpers/p38bRuntime')
const { waitForChatReady, composer } = require('./helpers/chatReady')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P4.4 stays off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const EVIDENCE = path.join(__dirname, '../../docs/phase4/p44/evidence')

function record(name, payload) {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  fs.writeFileSync(path.join(EVIDENCE, `${name}.json`), JSON.stringify({ at: new Date().toISOString(), ...payload }, null, 2))
}

async function paint(page) {
  return page.evaluate(() => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim()
    return {
      textLen: text.length,
      branded: Boolean(
        document.querySelector('.haven-shell, .parle-chat-layout, .parle-route-shell, [data-parle-nav-feedback], .parler-landing')
        || /parlé|Opening/i.test(text),
      ),
      feedback: Boolean(document.querySelector('[data-parle-nav-feedback], .parle-route-shell, .top-progress, [aria-busy="true"]')),
      sample: text.slice(0, 80),
    }
  })
}

test.describe('P4.4 loading and reliability', () => {
  test('protected navigation keeps branded feedback and never blanks', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    await expect(page.getByText(/This is your room/i)).toBeVisible({ timeout: 20_000 })
    const hops = [
      { name: /^Chapters$/i, path: /chapters/ },
      { name: /^Quotes/i, path: /quotes/ },
      { name: /^Home$/i, path: /dashboard/ },
      { name: /^Chat$/i, path: /chat/ },
    ]
    const samples = []
    for (const hop of hops) {
      const link = page.getByRole('link', { name: hop.name }).first()
      if (!(await link.isVisible().catch(() => false))) {
        await page.goto('/dashboard')
      }
      const clickable = page.getByRole('link', { name: hop.name }).first()
      await clickable.click()
      await page.waitForTimeout(120)
      const at120 = await paint(page)
      samples.push({ hop: hop.name.toString(), at120 })
      expect(at120.branded || at120.feedback).toBeTruthy()
      expect(at120.textLen).toBeGreaterThan(8)
      await expect(page).toHaveURL(hop.path, { timeout: 15_000 })
    }
    record(`nav-feedback-${testInfo.project.name}`, { samples })
  })

  test('failed send keeps the user text and offers retry', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    await page.route('**/api/chat/guest-send', (route) =>
      route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) }),
    )
    await page.goto('/chat')
    await waitForChatReady(page)
    await composer(page).fill('Please keep this failed send')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/try again|still here|couldn.?t respond/i).first()).toBeVisible({ timeout: 20_000 })
    const draft = await composer(page).inputValue().catch(() => '')
    const body = await page.locator('body').innerText()
    expect(draft.includes('Please keep this failed send') || body.includes('Please keep this failed send')).toBeTruthy()
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible()
    record(`send-fail-${testInfo.project.name}`, { draft, hasRetry: true })
  })

  test('expired session explains sign-in and does not mix guest chat', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    await cookieLogin(page, EMAIL)
    await page.goto('/chat')
    await waitForChatReady(page)
    await page.context().clearCookies()
    await page.reload()
    await expect(page.getByTestId('session-ended')).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/Guest mode/i)).toHaveCount(0)
    record(`session-ended-${testInfo.project.name}`, { url: page.url() })
  })

  test('switching conversations does not leak the previous reply', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    await cookieLogin(page, EMAIL)
    await page.goto('/chat')
    const ids = await page.evaluate(async () => {
      const create = async () => {
        const res = await fetch('/api/conversations', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: 'same-origin',
          body: JSON.stringify({ modeId: 'cross' }),
        })
        const data = await res.json()
        return data.conversation.id
      }
      return { a: await create(), b: await create() }
    })
    await page.route(`**/api/conversations/${ids.a}/messages`, async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 2500))
      await route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ reply: 'reply-for-conversation-a-only' }),
      })
    })
    await page.goto(`/chat?c=${ids.a}`)
    await waitForChatReady(page)
    await composer(page).fill('Message for A')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await page.goto(`/chat?c=${ids.b}`)
    await waitForChatReady(page)
    await page.waitForTimeout(2800)
    const body = await page.locator('body').innerText()
    expect(body).not.toContain('reply-for-conversation-a-only')
    record(`conversation-isolation-${testInfo.project.name}`, { ids, leaked: body.includes('reply-for-conversation-a-only') })
  })

  test('failed account delete announces the error and keeps the session', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    await cookieLogin(page, EMAIL)
    await page.route('**/api/user/account**', (route) => {
      if (route.request().method() === 'DELETE' || route.request().method() === 'POST') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'This account could not be fully removed.' }),
        })
      }
      return route.continue()
    })
    await page.goto('/dashboard')
    await expect(page.getByText(/This is your room/i)).toBeVisible({ timeout: 20_000 })
    const rail = page.locator('.haven-shell__rail')
    if (await rail.isVisible().catch(() => false)) await rail.hover()
    const settings = page.getByRole('button', { name: 'Settings' }).first()
    if (await settings.isVisible().catch(() => false)) await settings.click()
    else {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    }
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible({ timeout: 15_000 })
    await page.getByRole('button', { name: /Delete my account/i }).click()
    await page.getByLabel(/Type DELETE MY ACCOUNT/i).fill('DELETE MY ACCOUNT')
    await page.getByRole('button', { name: 'Delete account' }).click()
    await expect(page.getByText(/could not be fully removed/i)).toBeVisible({ timeout: 15_000 })
    await page.goto('/dashboard')
    await expect(page.getByText(/This is your room/i)).toBeVisible({ timeout: 15_000 })
    record(`account-delete-fail-${testInfo.project.name}`, { signedIn: true })
  })

  test('another account cannot read the first account conversation', async ({ page }) => {
    test.setTimeout(60_000)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    const created = await page.evaluate(async () => {
      const res = await fetch('/api/conversations', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'same-origin',
        body: JSON.stringify({ modeId: 'cross' }),
      })
      return res.json()
    })
    await cookieLogin(page, EMAIL_B)
    await page.goto('/dashboard')
    const status = await page.evaluate(async (id) => {
      const res = await fetch(`/api/conversations/${id}`, { credentials: 'same-origin' })
      return res.status
    }, created.conversation.id)
    expect(status).toBe(404)
  })
})

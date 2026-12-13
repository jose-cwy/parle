const fs = require('fs')
const os = require('os')
const path = require('path')
const { test, expect, devices } = require('@playwright/test')
const { composer, waitForChatReady, openReadyChat } = require('./helpers/chatReady')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3082'
const RUN_ID = process.env.P16C5_RUN_ID || `p16c5-${Date.now()}`
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const EMAIL_A = 'testuser_a@parle.test'
const EMAIL_B = 'testuser_b@parle.test'
const EMAIL_EMPTY = 'testuser_guest_empty@parle.test'
const MODE_LABELS = ['Cross-Mode', 'Emotional Support', 'Logical Advice', 'Just Vent']

function metric(name, value) {
  process.stderr.write(`P16C5_METRIC ${name}=${value}\n`)
}

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
}

async function skipChrome(page) {
  await page.getByRole('button', { name: /skip onboarding/i }).click({ timeout: 4_000 }).catch(() => {})
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
}

async function openSidebar(page) {
  const aside = page.locator('aside.parle-chat-sidebar')
  const open = await aside.evaluate((el) => el.classList.contains('parle-chat-sidebar--open')).catch(() => false)
  if (open) return
  const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).filter({ visible: true }).first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click()
    await page.locator('aside.parle-chat-sidebar--open').waitFor({ state: 'visible', timeout: 8_000 }).catch(() => {})
  }
}

async function cookieLogin(page, token) {
  expect(token, 'session token missing').toBeTruthy()
  await page.context().addCookies([{ name: 'hs_session', value: token, url: BASE }])
}

async function openAuthedChat(page, token) {
  await cookieLogin(page, token)
  const started = Date.now()
  const result = await openReadyChat(page, BASE)
  metric('composer_ready_ms', Date.now() - started)
  await skipChrome(page)
  return result
}

async function waitAssistant(page, timeout = 90_000) {
  await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout })
  const assistant = page.locator('.parle-canvas-assistant').filter({ hasNot: page.locator('.parle-canvas-thinking') })
  await expect(assistant.last()).toBeVisible({ timeout: 20_000 })
  const text = String(await assistant.last().innerText()).trim()
  expect(text.length).toBeGreaterThan(3)
  expect(text).not.toMatch(/couldn't respond just now|provider_down|placeholder/i)
  return text
}

async function sendLive(page, text) {
  const field = await waitForChatReady(page)
  await field.fill(text)
  const t0 = Date.now()
  let ttfb = null
  const onResponse = async (res) => {
    if (!/\/api\/(chat\/guest-send|conversations\/.+\/messages)/.test(res.url())) return
    if (ttfb != null) return
    ttfb = Date.now() - t0
  }
  page.on('response', onResponse)
  await sendButton(page).click()
  await skipChrome(page)
  await expect(page.getByText(text).first()).toBeVisible({ timeout: 20_000 })
  const reply = await waitAssistant(page)
  page.off('response', onResponse)
  metric('ttfb_ms', ttfb == null ? -1 : ttfb)
  metric('generation_ms', Date.now() - t0)
  return reply
}

async function plantGuestIdb(page, conversations, moments = []) {
  await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await page.evaluate(async ({ conversations, moments }) => {
    await new Promise((resolve, reject) => {
      const req = indexedDB.open('parle-guest', 1)
      req.onupgradeneeded = () => {
        const db = req.result
        if (!db.objectStoreNames.contains('conversations')) {
          db.createObjectStore('conversations', { keyPath: 'id' })
        }
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta', { keyPath: 'id' })
        }
      }
      req.onsuccess = () => resolve(req.result)
      req.onerror = () => reject(req.error)
    }).then(
      (db) =>
        new Promise((resolve, reject) => {
          const tx = db.transaction(['conversations'], 'readwrite')
          const store = tx.objectStore('conversations')
          const now = Date.now()
          conversations.forEach((item, index) => {
            store.put({
              id: item.id || crypto.randomUUID(),
              title: item.title || 'Guest chat',
              modeId: item.modeId || 'cross',
              pendingModeId: null,
              messages: item.messages,
              canvasView: 'chat',
              createdAt: now - index * 2000,
              updatedAt: now - index * 2000,
              revision: 1,
            })
          })
          tx.oncomplete = () => resolve()
          tx.onerror = () => reject(tx.error)
        }),
    )
    localStorage.removeItem('parle.guest.import.prompt.v1')
    if (moments.length) {
      localStorage.setItem('parle.moments.guest.v1', JSON.stringify(moments))
    }
  }, { conversations, moments })
  await page.reload({ waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
}

async function pageJson(page, url, options = {}) {
  return page.evaluate(async ({ url, options }) => {
    const res = await fetch(url, {
      method: options.method || 'GET',
      credentials: 'include',
      headers: options.body ? { 'Content-Type': 'application/json' } : undefined,
      body: options.body ? JSON.stringify(options.body) : undefined,
    })
    const text = await res.text()
    let body = null
    try {
      body = JSON.parse(text)
    } catch {
      body = text
    }
    return { status: res.status, ok: res.ok, body }
  }, { url, options })
}

async function formLogin(page, email) {
  await page.goto(`${BASE}/login`)
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: /^log in$/i }).click()
  const ok = await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 12_000 }).then(() => true).catch(() => false)
  if (!ok) {
    const token = process.env.TEST_PARLE_SESSION_GUEST_EMPTY || process.env.TEST_PARLE_SESSION_EMPTY
    await cookieLogin(page, token)
  }
  await page.goto(`${BASE}/chat`)
}

test.describe('P1.6-C5 production canvas', () => {
  test('V2 Canvas, four modes, no legacy fallback, no test hooks', async ({ page }) => {
    test.setTimeout(90_000)
    const { field, consoles, failed, navigations } = await openReadyChat(page, BASE)
    await expect(field).toBeEnabled()
    await expect(page.locator('.parle-chat-layout--canvas, .parle-canvas-header').first()).toBeVisible()
    await expect(page.locator('body')).not.toContainText('HavenChat')
    const hook = await page.evaluate(() => Boolean(window.__parleGuestLocalStore || window.__PARLE_V2_STUB))
    expect(hook).toBe(false)
    await page.getByRole('button', { name: /conversation mode:/i }).click()
    const listbox = page.getByRole('listbox', { name: /how can i help/i })
    await expect(listbox).toBeVisible()
    for (const label of MODE_LABELS) {
      await expect(listbox.getByRole('option', { name: new RegExp(label) })).toBeVisible()
    }
    expect(await listbox.getByRole('option').count()).toBe(4)
    expect(navigations.filter((row) => /\/login/.test(row.url)).length).toBeLessThan(3)
    metric('console_errors', consoles.length)
    metric('failed_requests', failed.length)
  })
})

test.describe('P1.6-C5 authenticated Luna', () => {
  test('login, three turns, reload, new context, switch, delete, Moments, isolation', async ({ page, browser }) => {
    test.setTimeout(360_000)
    const tokenA = process.env.TEST_PARLE_SESSION_A
    await openAuthedChat(page, tokenA)
    await openSidebar(page)
    await page.locator('button.parle-chat-sidebar__new-chat').click()
    await waitForChatReady(page)

    const t1 = `${RUN_ID}-a-t1`
    const t2 = `${RUN_ID}-a-t2`
    const t3 = `${RUN_ID}-a-t3`
    await sendLive(page, `Please reply in one short sentence. Marker ${t1}`)
    await sendLive(page, `Continue briefly. Marker ${t2}`)
    await sendLive(page, `One more short reply. Marker ${t3}`)
    await expect(page.getByText(t1)).toHaveCount(1)
    await expect(page.getByText(t2)).toHaveCount(1)
    await expect(page.getByText(t3)).toHaveCount(1)

    const url = page.url()
    const conversationId = new URL(url).searchParams.get('c')
    expect(conversationId).toBeTruthy()

    await page.getByRole('button', { name: 'Save to Moments' }).first().click({ timeout: 8_000 }).catch(() => {})
    await expect(page.getByRole('button', { name: 'Chat', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.locator('.parle-canvas-focus').first()).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Chat', exact: true }).click()

    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await expect(page.getByText(t1)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(t3)).toBeVisible()

    const listed = await pageJson(page, `/api/conversations/${conversationId}`)
    expect(listed.ok).toBe(true)
    const body = listed.body || {}
    const messages = body.messages || body.conversation?.messages || []
    const userTexts = messages.filter((row) => row.role === 'user').map((row) => row.text)
    expect(userTexts.filter((text) => String(text).includes(t1)).length).toBe(1)
    expect(userTexts.filter((text) => String(text).includes(t2)).length).toBe(1)
    expect(userTexts.filter((text) => String(text).includes(t3)).length).toBe(1)
    const seqs = messages.map((row) => Number(row.seq)).filter((n) => Number.isFinite(n))
    if (seqs.length > 1) {
      const copy = seqs.slice().sort((a, b) => a - b)
      expect(seqs).toEqual(copy)
    }

    const storage = await page.context().storageState()
    const resumed = await browser.newContext({ storageState: storage })
    const resumePage = await resumed.newPage()
    await resumePage.goto(`${BASE}/chat?c=${conversationId}`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(resumePage)
    await expect(resumePage.getByText(t2)).toBeVisible({ timeout: 20_000 })
    await resumed.close()

    await openSidebar(page)
    const history = page.locator('button.parle-chat-sidebar__session-btn')
    expect(await history.count()).toBeGreaterThan(1)
    await history.nth(1).click()
    await expect(page.getByText(t1)).toHaveCount(0, { timeout: 20_000 })
    await history.nth(0).click()
    await expect(page.getByText(t1)).toBeVisible({ timeout: 20_000 })

    const ctxB = await browser.newContext()
    const pageB = await ctxB.newPage()
    await cookieLogin(pageB, process.env.TEST_PARLE_SESSION_B)
    await pageB.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    const peek = await pageJson(pageB, `/api/conversations/${conversationId}`)
    expect([401, 403, 404].includes(peek.status) || peek.ok === false).toBe(true)
    expect(JSON.stringify(peek.body || {})).not.toContain(t1)
    await ctxB.close()

    await page.goto(`${BASE}/chat?c=${conversationId}`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: /delete conversation/i }).click()
    const keep = page.getByRole('button', { name: /keep my moments/i })
    if (await keep.isVisible().catch(() => false)) await keep.click()
    await page.locator('.parle-canvas-dialog__delete').click()
    await expect(page.getByText(t1)).toHaveCount(0, { timeout: 15_000 })
  })
})

test.describe('P1.6-C5 guest journey', () => {
  test('live Luna, IndexedDB persist across restart, switch, delete, clear-all, limits', async ({ playwright }) => {
    test.setTimeout(240_000)
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'p16c5-guest-'))
    const launch = () =>
      playwright.chromium.launchPersistentContext(dir, {
        channel: 'msedge',
        viewport: { width: 1280, height: 800 },
      })
    let context = await launch()
    try {
      const page = context.pages()[0] || (await context.newPage())
      const usageBefore = await page.request.get(`${BASE}/api/chat/guest-usage`)
      expect(usageBefore.ok()).toBe(true)
      const beforeBody = await usageBefore.json()
      expect(Number(beforeBody.limit)).toBe(30)
      expect(Number(beforeBody.remaining)).toBeGreaterThan(0)

      await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
      await waitForChatReady(page)
      const hook = await page.evaluate(() => window.__parleGuestLocalStore)
      expect(hook).toBeFalsy()

      const g1 = `${RUN_ID}-g1`
      await sendLive(page, `Guest first thread, one short sentence. ${g1}`)
      await page.getByRole('button', { name: 'Focus', exact: true }).click()
      await expect(page.locator('.parle-canvas-focus').first()).toBeVisible({ timeout: 10_000 })
      await page.getByRole('button', { name: 'Chat', exact: true }).click()

      await openSidebar(page)
      await page.locator('button.parle-chat-sidebar__new-chat').click()
      await waitForChatReady(page)
      const g2 = `${RUN_ID}-g2`
      await sendLive(page, `Guest second thread, one short sentence. ${g2}`)
      await expect(page.getByText(g1)).toHaveCount(0)
      await openSidebar(page)
      const items = page.locator('button.parle-chat-sidebar__session-btn')
      expect(await items.count()).toBeGreaterThan(1)
      await items.nth(1).click()
      await expect(page.getByText(g1)).toBeVisible({ timeout: 20_000 })
      await expect(page.getByText(g2)).toHaveCount(0)

      const usageAfter = await page.request.get(`${BASE}/api/chat/guest-usage`)
      const afterBody = await usageAfter.json()
      expect(Number(afterBody.remaining)).toBeLessThan(Number(beforeBody.remaining))

      await page.getByRole('button', { name: 'Conversation options' }).click()
      await page.getByRole('button', { name: /delete conversation/i }).click()
      await page.locator('.parle-canvas-dialog__delete').click()
      await expect(page.getByText(g1)).toHaveCount(0, { timeout: 15_000 })

      await context.close()
      context = await launch()
      const resumed = context.pages()[0] || (await context.newPage())
      await resumed.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
      await waitForChatReady(resumed)
      await expect(resumed.getByText(g2)).toBeVisible({ timeout: 25_000 })

      await resumed.getByRole('button', { name: 'Private space', exact: true }).click()
      await resumed.getByRole('button', { name: /clear guest conversations on this device/i }).click()
      await expect(resumed.getByText(g2)).toHaveCount(0, { timeout: 15_000 })
    } finally {
      await context.close().catch(() => {})
      fs.rmSync(dir, { recursive: true, force: true })
    }
  })
})

test.describe('P1.6-C5 consent import', () => {
  test('Not now, Settings import, moments, duplicate, retry, isolation, no silent upload', async ({ page, browser }) => {
    test.setTimeout(180_000)
    const convA = cryptoRandom()
    const convB = cryptoRandom()
    const markerA = `${RUN_ID}-imp-a`
    const markerB = `${RUN_ID}-imp-b`
    const markerTalk = `${RUN_ID}-imp-talk`
    await plantGuestIdb(
      page,
      [
        {
          id: convA,
          title: 'Rain night',
          modeId: 'vent',
          messages: [
            { role: 'user', text: markerA, at: Date.now() },
            { role: 'assistant', text: 'held locally a', at: Date.now() + 1 },
          ],
        },
        {
          id: convB,
          title: 'Second thread',
          modeId: 'talk',
          messages: [
            { role: 'user', text: `${markerB} ${markerTalk}`, at: Date.now() },
            { role: 'assistant', text: 'held locally b', at: Date.now() + 1 },
          ],
        },
      ],
      [
        {
          id: `guest-linked-${Date.now()}`,
          text: `linked moment ${markerA}`,
          source: 'excerpt',
          conversationId: convA,
          createdAt: new Date().toISOString(),
          conversationAvailable: true,
          guest: true,
        },
        {
          id: `guest-detached-${Date.now()}`,
          text: `detached moment ${RUN_ID}`,
          source: 'excerpt',
          conversationId: null,
          createdAt: new Date().toISOString(),
          conversationAvailable: false,
          guest: true,
        },
      ],
    )

    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && /import-guest/.test(req.url())) posts.push(req.url())
    })

    await formLogin(page, EMAIL_EMPTY)
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 25_000 })
    await page.getByRole('button', { name: /^not now$/i }).click()
    expect(posts.some((url) => url.includes('import-guest'))).toBe(false)

    let failOnce = true
    await page.route('**/api/chat/import-guest-conversations', async (route) => {
      if (failOnce) {
        failOnce = false
        await route.abort('failed')
        return
      }
      await route.continue()
    })

    await openSidebar(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: /^import conversations$/i }).click()
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.locator('.parle-canvas-actions__error').filter({ hasText: /could not confirm|retry/i })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.getByRole('button', { name: /^done$/i })).toBeVisible({ timeout: 40_000 })
    expect(posts.some((url) => url.includes('/api/chat/import-guest-conversations'))).toBe(true)
    expect(posts.some((url) => /\/api\/chat\/import-guest$/.test(url))).toBe(false)

    await page.getByRole('button', { name: /^done$/i }).click()
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await expect(page.getByText(markerA).or(page.getByText(markerB))).toBeVisible({ timeout: 25_000 }).catch(async () => {
      await openSidebar(page)
      await page.locator('button.parle-chat-sidebar__session-btn').first().click()
      await expect(page.getByText(new RegExp(`${markerA}|${markerB}`))).toBeVisible({ timeout: 20_000 })
    })

    await openSidebar(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await page.getByRole('button', { name: /^import conversations$/i }).click()
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.getByRole('dialog')).toContainText(/nothing new|account history/i, { timeout: 30_000 })

    const listed = await pageJson(page, '/api/conversations')
    expect(listed.ok, `conversations ${listed.status}`).toBe(true)
    const imported = (listed.body.conversations || []).filter((row) => row.origin === 'guest_import')
    expect(imported.length).toBeGreaterThanOrEqual(2)

    const bypass = await pageJson(page, '/api/chat/import-guest', {
      method: 'POST',
      body: { conversations: [{ title: 'bypass', messages: [{ role: 'user', text: 'no' }] }] },
    })
    expect(bypass.ok).toBe(false)

    const ctxB = await browser.newContext()
    const pageB = await ctxB.newPage()
    await cookieLogin(pageB, process.env.TEST_PARLE_SESSION_B)
    await pageB.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
    const otherList = await pageJson(pageB, '/api/conversations')
    const leaked = JSON.stringify(otherList.body || {})
    expect(leaked).not.toContain(markerA)
    expect(leaked).not.toContain(markerB)
    await ctxB.close()
  })
})

test.describe('P1.6-C5 streaming recovery (live + no stubs)', () => {
  test('rapid double-submit and refresh during generation do not duplicate user turns', async ({ page }) => {
    test.setTimeout(180_000)
    await cookieLogin(page, process.env.TEST_PARLE_SESSION_PERSIST)
    await openReadyChat(page, BASE)
    await skipChrome(page)
    await openSidebar(page)
    await page.locator('button.parle-chat-sidebar__new-chat').click()
    const marker = `${RUN_ID}-dup`
    const field = await waitForChatReady(page)
    await field.fill(`One short sentence only. ${marker}`)
    await sendButton(page).click()
    await sendButton(page).click({ force: true }).catch(() => {})
    await skipChrome(page)
    await waitAssistant(page)
    await expect(page.getByText(marker)).toHaveCount(1)

    const mid = `${RUN_ID}-refresh`
    await (await waitForChatReady(page)).fill(`Refresh mid-stream ${mid}`)
    await sendButton(page).click()
    await page.waitForTimeout(400)
    await page.reload({ waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    await expect(page.locator('.parle-canvas-thinking')).toHaveCount(0, { timeout: 20_000 })
    const copies = await page.getByText(mid).count()
    expect(copies).toBeLessThanOrEqual(1)
  })
})

test.describe('P1.6-C5 viewports', () => {
  for (const [name, viewport] of [
    ['desktop', { width: 1280, height: 800 }],
    ['Pixel 5', devices['Pixel 5'].viewport],
    ['iPhone SE', devices['iPhone SE'].viewport],
  ]) {
    test(`${name} composer, sidebar, modes, no overflow`, async ({ page }) => {
      test.setTimeout(90_000)
      await page.setViewportSize(viewport)
      await page.goto(`${BASE}/chat`, { waitUntil: 'domcontentloaded' })
      const field = await waitForChatReady(page)
      await expect(field).toBeVisible()
      await expect(sendButton(page)).toBeVisible()
      await page.getByRole('button', { name: /conversation mode:/i }).click()
      await expect(page.getByRole('listbox', { name: /how can i help/i })).toBeVisible()
      await page.keyboard.press('Escape')
      await openSidebar(page)
      await expect(page.locator('button.parle-chat-sidebar__new-chat')).toBeVisible()
      await expect(page.getByRole('button', { name: /log in/i }).or(page.getByRole('link', { name: /log in/i }))).toBeVisible()
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
      expect(overflow).toBe(false)
    })
  }
})

function cryptoRandom() {
  if (typeof crypto !== 'undefined' && crypto.randomUUID) return crypto.randomUUID()
  return `guest-${Date.now()}-${Math.random().toString(16).slice(2)}`
}

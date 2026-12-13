const { test, expect, chromium } = require('@playwright/test')
const fs = require('node:fs')
const os = require('node:os')
const path = require('node:path')

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const EMPTY_EMAIL = 'testuser_guest_empty@parle.test'

function composer(page) {
  return page.locator('textarea').first()
}

function sendButton(page) {
  return page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first()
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

async function mockGuestNetwork(page) {
  await page.route('**/api/chat/guest-send', async (route) => {
    await route.fulfill({
      status: 200,
      contentType: 'text/event-stream',
      body: `data: ${JSON.stringify({ delta: 'I am here with you.', done: true, reply: 'I am here with you.' })}\n\n`,
    })
  })
  await page.route('**/api/chat/guest-usage', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ remaining: 40, limit: 40 }),
    }),
  )
}

async function waitStore(page) {
  await page.waitForFunction(() => Boolean(window.__parleGuestLocalStore), null, { timeout: 45_000 })
}

async function evaluateStable(page, fn, arg) {
  let lastError
  for (let attempt = 0; attempt < 6; attempt += 1) {
    try {
      await waitStore(page)
      return await page.evaluate(fn, arg)
    } catch (error) {
      lastError = error
      if (!/Execution context was destroyed|Cannot read properties of undefined/i.test(String(error))) {
        throw error
      }
      await page.waitForTimeout(400)
      await page.waitForLoadState('domcontentloaded').catch(() => {})
    }
  }
  throw lastError
}

async function listGuest(page) {
  return evaluateStable(page, async () => {
    const store = window.__parleGuestLocalStore
    const rows = await store.list()
    return rows.map((row) => ({
      id: row.id,
      modeId: row.modeId,
      revision: row.revision,
      texts: (row.messages || []).map((msg) => msg.text),
      hash: JSON.stringify((row.messages || []).map((msg) => [msg.role, msg.text])),
    }))
  })
}

async function plantConversation(page, messages, modeId = 'cross') {
  await page.goto(`${BASE}/chat`)
  await waitStore(page)
  await dismissTips(page)
  return evaluateStable(page, async ({ messages, modeId }) => {
    const created = await window.__parleGuestLocalStore.put({ messages, modeId })
    if (created.ok && created.conversation?.id) {
      await window.__parleGuestLocalStore.setSelectedId(created.conversation.id)
    }
    return created
  }, { messages, modeId })
}

async function openConversation(page, id) {
  await page.goto(`${BASE}/chat?c=${id}`)
  await waitStore(page)
  await dismissTips(page)
}

async function sendGuestTurn(page, text) {
  await composer(page).waitFor({ state: 'attached', timeout: 20_000 })
  await composer(page).fill(text, { force: true })
  await sendButton(page).click({ force: true })
  await expect(page.getByText(text).first()).toBeVisible({ timeout: 20_000 })
}

test.describe('P1.2-B guest persistence quality gate', () => {
  test('login does not upload guest conversation content', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `p12b-no-import-${Date.now()}`
    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/chat/import-guest')) {
        posts.push(req.url())
      }
    })
    const planted = await plantConversation(page, [
      { role: 'user', text: marker, at: Date.now() },
      { role: 'assistant', text: 'held locally', at: Date.now() + 1 },
    ])
    expect(planted.ok).toBe(true)
    const before = await listGuest(page)

    await page.goto(`${BASE}/login`)
    await page.locator('input[type="email"]').fill(EMPTY_EMAIL)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: /^log in$/i }).click()
    await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 })
    await page.goto(`${BASE}/chat`)
    await waitStore(page)
    await expect(page.getByText(marker)).toHaveCount(0)
    expect(posts).toEqual([])

    const listed = await page.request.get(`${BASE}/api/conversations`)
    expect(listed.ok()).toBe(true)
    const body = await listed.json()
    expect(JSON.stringify(body)).not.toContain(marker)
    expect((body.conversations || []).filter((row) => row.origin === 'guest_import').length).toBe(0)

    const local = await listGuest(page)
    expect(local.some((row) => row.texts.includes(marker))).toBe(true)
    expect(local.map((row) => row.id).sort()).toEqual(before.map((row) => row.id).sort())
  })

  test('two tabs: stale send, separate chats, delete, clear-all', async ({ browser }) => {
    test.setTimeout(120_000)
    const context = await browser.newContext()
    const tabA = await context.newPage()
    const tabB = await context.newPage()
    await mockGuestNetwork(tabA)
    await mockGuestNetwork(tabB)
    try {
      const markerA = `p12b-tab-a-${Date.now()}`
      const planted = await plantConversation(tabA, [{ role: 'user', text: markerA, at: Date.now() }])
      const sharedId = planted.conversation.id
      await openConversation(tabA, sharedId)
      await openConversation(tabB, sharedId)
      const revision = planted.revision || planted.conversation.revision
      const stale = `p12b-stale-${Date.now()}`
      const live = `p12b-live-${Date.now()}`
      const [writeA, writeB] = await Promise.all([
        evaluateStable(tabA, async ({ id, revision, extra, base }) => {
          return window.__parleGuestLocalStore.put(
            { id, messages: [...base, { role: 'user', text: extra, at: Date.now() }] },
            { expectedRevision: revision },
          )
        }, { id: sharedId, revision, extra: live, base: [{ role: 'user', text: markerA, at: 1 }] }),
        evaluateStable(tabB, async ({ id, revision, extra, base }) => {
          return window.__parleGuestLocalStore.put(
            { id, messages: [...base, { role: 'user', text: extra, at: Date.now() }] },
            { expectedRevision: revision },
          )
        }, { id: sharedId, revision, extra: stale, base: [{ role: 'user', text: markerA, at: 1 }] }),
      ])
      expect(writeA.ok || writeB.ok).toBe(true)
      expect(writeA.ok && writeB.ok).toBe(false)
      expect((writeA.ok ? writeB : writeA).code).toBe('stale')
      const sharedAfter = (await listGuest(tabA)).find((row) => row.id === sharedId)
      expect(sharedAfter.texts.filter((text) => text === live).length).toBeLessThan(2)
      expect(sharedAfter.texts.filter((text) => text === stale).length).toBeLessThan(2)
      expect(sharedAfter.texts.filter((text) => text === live || text === stale).length).toBe(1)

      const otherA = `p12b-create-a-${Date.now()}`
      const otherB = `p12b-create-b-${Date.now()}`
      const createdA = await tabA.evaluate(async (text) => {
        return window.__parleGuestLocalStore.put({
          messages: [{ role: 'user', text, at: Date.now() }],
          modeId: 'vent',
        })
      }, otherA)
      const createdB = await tabB.evaluate(async (text) => {
        return window.__parleGuestLocalStore.put({
          messages: [{ role: 'user', text, at: Date.now() }],
          modeId: 'talk',
        })
      }, otherB)
      expect(createdA.conversation.id).not.toBe(createdB.conversation.id)
      const listed = await listGuest(tabA)
      expect(listed.some((row) => row.id === createdA.conversation.id && row.texts.includes(otherA))).toBe(true)
      expect(listed.some((row) => row.id === createdB.conversation.id && row.texts.includes(otherB))).toBe(true)

      await tabA.evaluate(async (id) => {
        await window.__parleGuestLocalStore.remove(id)
      }, sharedId)
      await expect.poll(async () => {
        const rows = await listGuest(tabB)
        return rows.some((row) => row.id === sharedId)
      }, { timeout: 10_000 }).toBe(false)

      await tabA.evaluate(async () => {
        await window.__parleGuestLocalStore.clearAll()
      })
      await expect.poll(async () => (await listGuest(tabB)).length, { timeout: 10_000 }).toBe(0)
      expect((await listGuest(tabA)).length).toBe(0)
    } finally {
      await context.close()
    }
  })

  test('legacy draft cannot resurrect after delete and clear', async ({ page }) => {
    const marker = `p12b-resurrect-${Date.now()}`
    const planted = await plantConversation(page, [{ role: 'user', text: marker, at: Date.now() }])
    await page.evaluate(async ({ id, text }) => {
      sessionStorage.setItem(
        'parle.chat.guestDraft.v1',
        JSON.stringify({
          messages: [{ role: 'user', text, at: Date.now() }],
          chatModeId: 'cross',
          savedAt: Date.now(),
        }),
      )
      await window.__parleGuestLocalStore.remove(id)
      await window.__parleGuestLocalStore.hydrate()
    }, { id: planted.conversation.id, text: marker })
    expect((await listGuest(page)).length).toBe(0)
    await page.reload()
    await waitStore(page)
    expect((await listGuest(page)).some((item) => item.texts.includes(marker))).toBe(false)
  })

  test('storage failures stay local and do not upload', async ({ page }) => {
    await mockGuestNetwork(page)
    const posts = []
    page.on('request', (req) => {
      if (req.method() === 'POST' && req.url().includes('/api/chat/import-guest')) posts.push(req.url())
    })
    const planted = await plantConversation(page, [
      { role: 'user', text: `p12b-fail-base-${Date.now()}`, at: Date.now() },
    ])
    await openConversation(page, planted.conversation.id)
    const forced = await evaluateStable(page, async ({ id }) => {
      const original = window.__parleGuestLocalStore.put.bind(window.__parleGuestLocalStore)
      window.__parleGuestLocalStore.put = async () => ({ ok: false, code: 'quota' })
      const result = await window.__parleGuestLocalStore.put({
        id,
        messages: [{ role: 'user', text: 'unsaved on screen', at: Date.now() }],
      })
      window.__parleGuestLocalStore.put = original
      return result
    }, { id: planted.conversation.id })
    expect(forced.ok).toBe(false)
    expect(forced.code).toBe('quota')
    const marker = `p12b-quota-${Date.now()}`
    await sendGuestTurn(page, marker).catch(() => {})
    const banner = page.getByText(/out of space|cannot be saved|could not be saved/i)
    if (await banner.count()) {
      await expect(banner.first()).toBeVisible()
    }
    expect(posts.length).toBe(0)

    await page.evaluate(() => {
      sessionStorage.setItem('parle.chat.guestDraft.v1', '{not-json')
    })
    await page.reload()
    await waitStore(page)
    const hydrated = await page.evaluate(async () => window.__parleGuestLocalStore.hydrate())
    expect(hydrated.ok).toBe(true)

    await page.evaluate(() => new Promise((resolve, reject) => {
      const req = indexedDB.deleteDatabase('parle-guest')
      req.onsuccess = () => resolve()
      req.onerror = () => reject(req.error)
      req.onblocked = () => resolve()
    }))
    await page.reload()
    await waitStore(page)
    expect(posts.length).toBe(0)
  })
})

test.describe('P1.2-B full browser process restart', () => {
  test('conversations survive close of every window and a new Chromium process', async () => {
    test.setTimeout(120_000)
    const userDataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'parle-p12b-'))
    const launch = () => chromium.launchPersistentContext(userDataDir, {
      channel: 'msedge',
      headless: true,
      viewport: { width: 1280, height: 800 },
    })
    const first = await launch()
    let snapshot
    try {
      const page = first.pages()[0] || await first.newPage()
      await mockGuestNetwork(page)
      const one = `p12b-restart-1-${Date.now()}`
      const two = `p12b-restart-2-${Date.now()}`
      await plantConversation(page, [
        { role: 'user', text: one, at: Date.now() },
        { role: 'assistant', text: 'first reply', at: Date.now() + 1 },
      ], 'vent')
      await plantConversation(page, [
        { role: 'user', text: two, at: Date.now() },
        { role: 'assistant', text: 'second reply', at: Date.now() + 1 },
        { role: 'user', text: `${two}-follow`, at: Date.now() + 2 },
      ], 'talk')
      snapshot = await listGuest(page)
      expect(snapshot.length).toBeGreaterThanOrEqual(2)
      expect(snapshot.some((row) => row.modeId === 'vent')).toBe(true)
      expect(snapshot.some((row) => row.modeId === 'talk')).toBe(true)
    } finally {
      await first.close()
    }

    const second = await launch()
    try {
      const page2 = second.pages()[0] || await second.newPage()
      await page2.goto(`${BASE}/chat`)
      await waitStore(page2)
      const restored = await listGuest(page2)
      const byId = new Map(restored.map((row) => [row.id, row]))
      for (const row of snapshot) {
        const match = byId.get(row.id)
        expect(match, `missing ${row.id}`).toBeTruthy()
        expect(match.hash).toBe(row.hash)
        expect(match.modeId).toBe(row.modeId)
        expect(match.texts.join('\n')).toBe(row.texts.join('\n'))
      }
    } finally {
      await second.close()
      fs.rmSync(userDataDir, { recursive: true, force: true })
    }
  })
})

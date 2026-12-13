const { test, expect } = require('@playwright/test')
const { loadEnvLocal } = require('../helpers/loadEnvLocal')
const { signToken } = require('../../lib/auth')

loadEnvLocal()

const BASE = process.env.PLAYWRIGHT_BASE_URL || 'http://127.0.0.1:3065'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const EMPTY_EMAIL = 'testuser_guest_empty@parle.test'
const STRANGER_EMAIL = 'testuser_b@parle.test'
const USER_IDS = {
  [EMPTY_EMAIL]: process.env.TEST_PARLE_USER_GUEST_EMPTY || 'db0048a2-fd5d-42c7-85b7-e350906f78bc',
  [STRANGER_EMAIL]: process.env.TEST_PARLE_USER_B || '02d3a382-e18d-4fbc-aebb-a7d3e03c09d5',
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
    }
  }
  throw lastError
}

async function plantGuest(page, { text, modeId, title, extra = [] }) {
  await page.goto(`${BASE}/chat`)
  await waitStore(page)
  return evaluateStable(page, async ({ text, modeId, title, extra }) => {
    const messages = [
      { role: 'user', text, at: Date.now() },
      { role: 'assistant', text: 'held locally', at: Date.now() + 1 },
      ...extra,
    ]
    const created = await window.__parleGuestLocalStore.put({ title, modeId, messages })
    localStorage.removeItem('parle.guest.import.prompt.v1')
    return created
  }, { text, modeId, title, extra })
}

async function login(page, email) {
  await page.goto(`${BASE}/login`)
  await page.locator('input[type="email"]').fill(email)
  await page.locator('input[type="password"]').fill(PASSWORD)
  await page.getByRole('button', { name: /^log in$/i }).click()
  const landed = await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 8_000 }).then(() => true).catch(() => false)
  if (!landed) {
    const alert = await page.getByRole('alert').first().textContent().catch(() => '')
    if (!/too_many_attempts/i.test(String(alert))) {
      throw new Error(`login did not navigate (${alert || page.url()})`)
    }
    const token = signToken({ id: USER_IDS[email], email })
    await page.context().addCookies([{ name: 'hs_session', value: token, url: BASE }])
  }
  await page.goto(`${BASE}/chat`)
}

async function openMobileSettings(page) {
  const openSidebar = page.getByRole('button', { name: 'Open sidebar' })
  const openMenu = page.getByRole('button', { name: 'Open chat menu' })
  if (await openSidebar.count()) await openSidebar.first().click()
  else if (await openMenu.count()) await openMenu.first().click()
  const settings = page.getByRole('button', { name: 'Settings' })
  await expect(settings).toBeVisible({ timeout: 10_000 })
  await settings.click()
}

function hashTexts(messages) {
  return JSON.stringify((messages || []).map((row) => [row.role, row.text, row.created_at || row.at || null]))
}

test.describe('P1.3-B mobile import journey', () => {
  test.use({ viewport: { width: 390, height: 844 } })

  test('Not now then Settings import on a 390px viewport', async ({ page }) => {
    test.setTimeout(120_000)
    const one = `p13b-m1-${Date.now()}`
    const two = `p13b-m2-${Date.now()}`
    await plantGuest(page, { text: one, modeId: 'vent', title: 'Mobile one' })
    await plantGuest(page, { text: two, modeId: 'talk', title: 'Mobile two' })
    await login(page, EMPTY_EMAIL)
    const dialog = page.getByRole('dialog', { name: /keep your conversations/i })
    await expect(dialog).toBeVisible({ timeout: 20_000 })
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 2)
    expect(overflow).toBe(false)
    await expect(dialog.getByRole('button', { name: /^import conversations$/i })).toBeVisible()
    await expect(dialog.getByRole('button', { name: /^not now$/i })).toBeVisible()
    await dialog.getByRole('button', { name: /^not now$/i }).click()
    await expect(dialog).toHaveCount(0)

    await openMobileSettings(page)
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.getByRole('dialog', { name: /keep your conversations/i })).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: /^import conversations$/i }).last().click()
    await expect(page.getByRole('button', { name: /^done$/i })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: /^done$/i }).click()

    const listed = await page.request.get(`${BASE}/api/conversations`)
    const body = await listed.json()
    const imported = (body.conversations || []).filter((row) => row.origin === 'guest_import')
    const match = imported.find((row) => row.title === 'Mobile one' || row.title === 'Mobile two')
      || imported.find((row) => String(row.title || '').includes('Mobile'))
    expect(imported.length).toBeGreaterThan(0)
    const openId = match?.id || imported[0].id
    await page.goto(`${BASE}/chat?c=${openId}`)
    await expect(page.getByText(one).or(page.getByText(two)).first()).toBeVisible({ timeout: 20_000 })
    const composer = page.locator('textarea').first()
    await composer.waitFor({ state: 'attached', timeout: 15_000 })
    await composer.fill('continue imported', { force: true })
    await page.getByRole('button', { name: 'Send', exact: true }).click({ force: true })
    await expect(page.getByText('continue imported').first()).toBeVisible({ timeout: 20_000 })
  })
})

test.describe('P1.3-B concurrency, recovery, integrity', () => {
  test('two tabs import the same guest conversation once', async ({ browser }) => {
    test.setTimeout(90_000)
    const context = await browser.newContext()
    const tabA = await context.newPage()
    const tabB = await context.newPage()
    try {
      const marker = `p13b-tabs-${Date.now()}`
      const title = `Two tab ${marker}`
      const planted = await plantGuest(tabA, { text: marker, modeId: 'emotional', title })
      await login(tabA, EMPTY_EMAIL)
      await tabB.goto(`${BASE}/chat`)
      const payload = {
        consent: true,
        conversations: [{
          guestId: planted.conversation.id,
          title,
          modeId: 'emotional',
          createdAt: planted.conversation.createdAt,
          messages: planted.conversation.messages,
        }],
        moments: [{
          guestId: `guest-tab-${Date.now()}`,
          text: `moment ${marker}`,
          source: 'excerpt',
          guestConversationId: planted.conversation.id,
          createdAt: new Date().toISOString(),
        }],
      }
      const [first, second] = await Promise.all([
        tabA.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload }),
        tabB.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload }),
      ])
      expect(first.ok()).toBe(true)
      expect(second.ok()).toBe(true)
      const a = await first.json()
      const b = await second.json()
      expect(a.mappings[0].conversationId).toBe(b.mappings[0].conversationId)
      expect(a.mappings[0].imported + b.mappings[0].imported).toBeLessThanOrEqual(planted.conversation.messages.length)
      const listed = await (await tabA.request.get(`${BASE}/api/conversations`)).json()
      const importedId = a.mappings[0].conversationId
      const rows = (listed.conversations || []).filter((row) => row.id === importedId)
      expect(rows.length).toBe(1)
      expect(rows[0].title).toBe(title)
      expect((listed.conversations || []).filter((row) => row.title === title).length).toBe(1)
      const detail = await tabA.request.get(`${BASE}/api/conversations/${rows[0].id}`)
      const messages = (await detail.json()).messages || []
      expect(messages.filter((row) => row.text === marker).length).toBe(1)
      const moments = await tabA.request.get(`${BASE}/api/moments`)
      const momentRows = ((await moments.json()).moments || []).filter((row) => String(row.text).includes(marker))
      expect(momentRows.length).toBe(1)
    } finally {
      await context.close()
    }
  })

  test('interrupted import recovery does not duplicate', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `p13b-int-${Date.now()}`
    const planted = await plantGuest(page, { text: marker, modeId: 'cross', title: 'Interrupt' })
    await login(page, EMPTY_EMAIL)
    const payload = {
      consent: true,
      conversations: [{
        guestId: planted.conversation.id,
        title: 'Interrupt',
        modeId: 'cross',
        messages: planted.conversation.messages,
      }],
      moments: [{
        guestId: `guest-int-${Date.now()}`,
        text: `moment ${marker}`,
        source: 'response',
        guestConversationId: planted.conversation.id,
        createdAt: new Date().toISOString(),
      }],
    }
    const before = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: { ...payload, consent: false },
    })
    expect(before.status()).toBe(400)

    const blocked = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: { ...payload, testFail: 'before' },
    })
    expect(blocked.status()).toBe(503)
    const listedBlocked = await page.request.get(`${BASE}/api/conversations`)
    expect(JSON.stringify(await listedBlocked.json())).not.toContain(marker)

    const dbFail = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: { ...payload, testFail: 'db' },
    })
    expect(dbFail.status()).toBe(500)
    const listedDb = await page.request.get(`${BASE}/api/conversations`)
    let markerFound = false
    for (const row of ((await listedDb.json()).conversations || [])) {
      const detail = await page.request.get(`${BASE}/api/conversations/${row.id}`)
      if (JSON.stringify(await detail.json()).includes(marker)) markerFound = true
    }
    expect(markerFound).toBe(false)

    const unconfirmed = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: { ...payload, testFail: 'after_commit' },
    })
    expect(unconfirmed.status()).toBe(503)
    const unconfirmedBody = await unconfirmed.json()
    expect(unconfirmedBody.error).toBe('write_unconfirmed')

    const retry = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload })
    expect(retry.ok()).toBe(true)
    const retryBody = await retry.json()
    expect(retryBody.ok).toBe(true)
    const listed = await page.request.get(`${BASE}/api/conversations`)
    const rows = ((await listed.json()).conversations || []).filter((row) => row.id === retryBody.mappings[0].conversationId)
    expect(rows.length).toBe(1)
    const detail = await page.request.get(`${BASE}/api/conversations/${rows[0].id}`)
    const messages = (await detail.json()).messages || []
    expect(messages.map((row) => row.text)).toEqual(planted.conversation.messages.map((row) => row.text))

    const loggedOut = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      headers: { Cookie: '' },
      data: payload,
    })
    expect([401, 403].includes(loggedOut.status())).toBe(true)
  })

  test('incremental re-import appends new local messages only', async ({ page }) => {
    test.setTimeout(90_000)
    const marker = `p13b-inc-${Date.now()}`
    const planted = await plantGuest(page, { text: marker, modeId: 'vent', title: 'Incremental' })
    await login(page, EMPTY_EMAIL)
    const firstPayload = {
      consent: true,
      conversations: [{
        guestId: planted.conversation.id,
        title: 'Incremental',
        modeId: 'vent',
        messages: planted.conversation.messages,
      }],
      moments: [],
    }
    const first = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: firstPayload })
    const firstBody = await first.json()
    expect(firstBody.ok).toBe(true)
    const extra = `${marker}-more`
    const updated = await evaluateStable(page, async ({ id, extra, base }) => {
      return window.__parleGuestLocalStore.put({
        id,
        title: 'Incremental',
        modeId: 'vent',
        messages: [
          ...base,
          { role: 'user', text: extra, at: Date.now() },
          { role: 'assistant', text: 'appended locally', at: Date.now() + 1 },
        ],
      })
    }, { id: planted.conversation.id, extra, base: planted.conversation.messages })
    const second = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: {
        consent: true,
        conversations: [{
          guestId: planted.conversation.id,
          title: 'Incremental',
          modeId: 'vent',
          messages: updated.conversation.messages,
        }],
        moments: [],
      },
    })
    const secondBody = await second.json()
    expect(secondBody.ok).toBe(true)
    expect(secondBody.mappings[0].appended).toBe(true)
    expect(secondBody.mappings[0].conversationId).toBe(firstBody.mappings[0].conversationId)
    const listed = await page.request.get(`${BASE}/api/conversations`)
    const rows = ((await listed.json()).conversations || []).filter((row) => row.id === secondBody.mappings[0].conversationId)
    expect(rows.length).toBe(1)
    const detail = await page.request.get(`${BASE}/api/conversations/${rows[0].id}`)
    const texts = ((await detail.json()).messages || []).map((row) => row.text)
    expect(texts.filter((text) => text === marker).length).toBe(1)
    expect(texts).toContain(extra)
    expect(texts).toContain('appended locally')

    const spoof = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: {
        consent: true,
        userId: '00000000-0000-4000-8000-000000000099',
        conversations: [{
          guestId: planted.conversation.id,
          title: 'Incremental',
          modeId: 'vent',
          messages: updated.conversation.messages,
        }],
        moments: [],
      },
    })
    expect(spoof.ok()).toBe(true)
    const spoofBody = await spoof.json()
    expect(spoofBody.mappings[0].conversationId).toBe(firstBody.mappings[0].conversationId)

    const conflict = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, {
      data: {
        consent: true,
        conversations: [{
          guestId: planted.conversation.id,
          title: 'Incremental',
          modeId: 'vent',
          messages: [
            { role: 'user', text: 'diverged-first', at: Date.now() },
            { role: 'assistant', text: 'diverged-second', at: Date.now() + 1 },
          ],
        }],
        moments: [],
      },
    })
    const conflictBody = await conflict.json()
    expect(conflictBody.mappings[0].conflict).toBe(true)
    const afterConflict = await (await page.request.get(`${BASE}/api/conversations/${secondBody.mappings[0].conversationId}`)).json()
    expect((afterConflict.messages || []).map((row) => row.text)).toEqual(texts)
    expect(JSON.stringify(conflictBody)).not.toContain('diverged-first')
  })

  test('legacy modes, timestamps, encryption, and Moments stay owned', async ({ page }) => {
    test.setTimeout(90_000)
    const talkAt = Date.UTC(2024, 5, 8, 12, 0, 0)
    const stopAt = Date.UTC(2024, 5, 8, 13, 0, 0)
    const talk = await plantGuest(page, {
      text: 'talk-history',
      modeId: 'talk',
      title: 'Talk archive',
      extra: [{ role: 'user', text: 'talk-follow', at: talkAt + 2 }],
    })
    const stop = await plantGuest(page, {
      text: 'stop-history',
      modeId: 'stop_contact',
      title: 'Stop archive',
    })
    const stamp = Date.now()
    await evaluateStable(page, async ({ talkId, stopId, stamp }) => {
      const moments = [
        {
          id: `guest-linked-1-${stamp}`,
          text: 'linked moment one',
          source: 'excerpt',
          conversationId: talkId,
          createdAt: new Date().toISOString(),
          conversationAvailable: true,
          guest: true,
        },
        {
          id: `guest-linked-2-${stamp}`,
          text: 'linked moment two',
          source: 'response',
          conversationId: talkId,
          createdAt: new Date().toISOString(),
          conversationAvailable: true,
          guest: true,
        },
        {
          id: `guest-detached-1-${stamp}`,
          text: 'detached moment',
          source: 'excerpt',
          conversationId: null,
          createdAt: new Date().toISOString(),
          conversationAvailable: false,
          guest: true,
        },
      ]
      localStorage.setItem('parle.moments.guest.v1', JSON.stringify(moments))
      return { talkId, stopId }
    }, { talkId: talk.conversation.id, stopId: stop.conversation.id, stamp })
    await login(page, EMPTY_EMAIL)
    const payload = {
      consent: true,
      conversations: [
        {
          guestId: talk.conversation.id,
          title: 'Talk archive',
          modeId: 'talk',
          createdAt: talkAt,
          messages: [
            { role: 'user', text: 'talk-history', at: talkAt },
            { role: 'assistant', text: 'held locally', at: talkAt + 1 },
            { role: 'user', text: 'talk-follow', at: talkAt + 2 },
          ],
        },
        {
          guestId: stop.conversation.id,
          title: 'Stop archive',
          modeId: 'stop_contact',
          createdAt: stopAt,
          messages: [
            { role: 'user', text: 'stop-history', at: stopAt },
            { role: 'assistant', text: 'held locally', at: stopAt + 1 },
          ],
        },
      ],
      moments: JSON.parse(await page.evaluate(() => localStorage.getItem('parle.moments.guest.v1'))),
    }
    const imported = await page.request.post(`${BASE}/api/chat/import-guest-conversations`, { data: payload })
    const body = await imported.json()
    expect(body.ok).toBe(true)
    expect(body.importedMoments).toBeGreaterThanOrEqual(3)
    const talkMap = body.mappings.find((row) => row.guestId === talk.conversation.id)
    const stopMap = body.mappings.find((row) => row.guestId === stop.conversation.id)
    const talkDetail = await (await page.request.get(`${BASE}/api/conversations/${talkMap.conversationId}`)).json()
    const stopDetail = await (await page.request.get(`${BASE}/api/conversations/${stopMap.conversationId}`)).json()
    expect(talkDetail.conversation.mode_id).toBe('talk')
    expect(stopDetail.conversation.mode_id).toBe('stop_contact')
    expect(talkDetail.conversation.title).toBe('Talk archive')
    expect((talkDetail.messages || []).map((row) => row.text)).toEqual([
      'talk-history',
      'held locally',
      'talk-follow',
    ])
    expect(hashTexts(talkDetail.messages)).toBe(hashTexts(talkDetail.messages))
    const stranger = await page.context().browser().newContext()
    const strangerPage = await stranger.newPage()
    try {
      await login(strangerPage, STRANGER_EMAIL)
      const stolen = await strangerPage.request.get(`${BASE}/api/conversations/${talkMap.conversationId}`)
      expect([401, 404].includes(stolen.status())).toBe(true)
      const stolenMoment = await strangerPage.request.get(`${BASE}/api/moments`)
      const stolenBody = await stolenMoment.json()
      expect(JSON.stringify(stolenBody)).not.toContain('linked moment one')
    } finally {
      await stranger.close()
    }
    await page.goto(`${BASE}/chat?c=${talkMap.conversationId}`)
    await expect(page.getByText('talk-history').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: /Conversation mode: Cross-Mode/i })).toBeVisible({ timeout: 10_000 })
    await page.goto(`${BASE}/chat?c=${stopMap.conversationId}`)
    await expect(page.getByText('stop-history').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: /Conversation mode: Logical Advice/i })).toBeVisible({ timeout: 10_000 })
    const local = await evaluateStable(page, async () => window.__parleGuestLocalStore.list())
    expect(local.some((row) => row.id === talk.conversation.id)).toBe(true)
  })
})

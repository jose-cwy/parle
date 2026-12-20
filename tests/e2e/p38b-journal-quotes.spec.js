const { test, expect } = require('@playwright/test')
const { cookieLogin, withSynthClient, loadRuntime } = require('./helpers/p38bRuntime')
const { encrypt } = require('../../lib/security/encryption')
const { signToken } = require('../../lib/auth')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const NOTE = 'Synthetic historical journal: I named the boundary and kept it.'

async function dismissJournalPrivacy(page) {
  const understand = page.getByRole('button', { name: /^I understand$/i })
  await expect(understand).toBeVisible({ timeout: 20_000 })
  await understand.click()
  await expect(understand).toHaveCount(0, { timeout: 10_000 })
}

async function visibleEntryBody(page) {
  const nodes = page.getByText(/named the boundary/i)
  await expect.poll(async () => {
    const n = await nodes.count()
    for (let i = 0; i < n; i += 1) {
      if (await nodes.nth(i).isVisible()) return true
    }
    return false
  }, { timeout: 20_000 }).toBe(true)
}

async function clickVisible(locator) {
  const n = await locator.count()
  for (let i = 0; i < n; i += 1) {
    if (await locator.nth(i).isVisible()) {
      await locator.nth(i).click()
      return
    }
  }
  throw new Error(`no visible match for ${locator}`)
}

test('historical Journal retrieve, cancel, confirm delete', async ({ page }, testInfo) => {
  test.setTimeout(120_000)
  const session = await cookieLogin(page, EMAIL)
  const runtime = loadRuntime()
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  const past = await withSynthClient(async (client) => {
    const day = (
      await client.query(`SELECT to_char(CURRENT_DATE - INTERVAL '3 days', 'YYYY-MM-DD') AS d`)
    ).rows[0].d
    const inserted = await client.query(
      `INSERT INTO diary (user_id, content, entry_date, created_at)
       VALUES ($1, $2, $3::date, now() - INTERVAL '3 days')
       ON CONFLICT (user_id, entry_date) DO UPDATE SET content = EXCLUDED.content
       RETURNING id`,
      [session.id, encrypt(NOTE), day],
    )
    return { day, id: inserted.rows[0].id }
  })

  await page.goto('/journal')
  await expect(page.getByRole('button', { name: /^I understand$/i })).toBeVisible({ timeout: 20_000 })
  await dismissJournalPrivacy(page)
  await expect(page.getByRole('button', { name: `${past.day}, entry` })).toBeVisible({ timeout: 20_000 })

  const listed = await page.request.get('/api/journal')
  expect(listed.ok()).toBeTruthy()
  const rows = await listed.json()
  const match = (rows || []).find((row) => Number(row.id) === Number(past.id) || String(row.entry_date || '').startsWith(past.day))
  expect(match).toBeTruthy()
  const body = String(match.content || match.body || '')
  expect(body).toMatch(/named the boundary/i)

  const retiredPost = await page.request.post('/api/journal', { data: { content: 'no' } })
  expect(retiredPost.status()).toBe(410)
  const retiredPut = await page.request.put(`/api/journal/${past.id}`, { data: { content: 'no' } })
  expect(retiredPut.status()).toBe(410)

  await page.getByRole('button', { name: `${past.day}, entry` }).click()
  await visibleEntryBody(page)

  await clickVisible(page.getByRole('button', { name: /Remove this page/i }))
  await expect.poll(async () => {
    const nodes = page.getByText(/outside that deletion/i)
    const n = await nodes.count()
    for (let i = 0; i < n; i += 1) {
      if (await nodes.nth(i).isVisible()) return true
    }
    return false
  }).toBe(true)
  await clickVisible(page.getByRole('button', { name: /^Keep$/i }))
  await visibleEntryBody(page)

  await clickVisible(page.getByRole('button', { name: /Remove this page/i }))
  const deleteReq = page.waitForRequest(
    (req) => req.method() === 'DELETE' && req.url().includes(`/api/journal/${past.id}`),
  )
  await clickVisible(page.getByRole('button', { name: /^(Remove page|Remove)$/i }))
  const initiated = await deleteReq
  expect(initiated.method()).toBe('DELETE')
  await expect.poll(async () => {
    const nodes = page.getByText(/named the boundary/i)
    const n = await nodes.count()
    let visible = 0
    for (let i = 0; i < n; i += 1) {
      if (await nodes.nth(i).isVisible()) visible += 1
    }
    return visible
  }, { timeout: 15_000 }).toBe(0)

  await page.reload()
  const understand = page.getByRole('button', { name: /^I understand$/i })
  if (await understand.isVisible().catch(() => false)) {
    await understand.click()
    await expect(understand).toHaveCount(0)
  }
  await expect(page.getByRole('button', { name: `${past.day}, entry` })).toHaveCount(0)

  const remaining = await withSynthClient(async (client) => {
    const found = await client.query('SELECT id FROM diary WHERE id = $1', [past.id])
    return found.rows.length
  })
  expect(remaining).toBe(0)

  const other = await withSynthClient(async (client) => {
    const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL_B])
    return found.rows[0]
  })
  const otherToken = signToken({ id: other.id, email: other.email })
  const origin = process.env.PLAYWRIGHT_BASE_URL || runtime.origin
  const isolation = await page.request.get(`${origin}/api/journal/${past.id}`, {
    headers: { cookie: `hs_session=${otherToken}` },
  })
  expect([403, 404]).toContain(isolation.status())
  const isolationDelete = await page.request.delete(`${origin}/api/journal/${past.id}`, {
    headers: { cookie: `hs_session=${otherToken}` },
  })
  expect([403, 404]).toContain(isolationDelete.status())
  void testInfo
})

test('Quotes favourite lifecycle and retired read tracking', async ({ page }) => {
  test.setTimeout(90_000)
  const session = await cookieLogin(page, EMAIL)
  await withSynthClient(async (client) => {
    await client.query('DELETE FROM quote_favorites WHERE user_id = $1', [session.id])
  })

  await page.goto('/quotes')
  const save = page.getByRole('button', { name: /Save this line/i }).first()
  await expect(save).toBeVisible({ timeout: 20_000 })
  const post = page.waitForRequest((req) => req.method() === 'POST' && req.url().includes('/api/quotes/favorites'))
  await save.click()
  const posted = await post
  expect(posted.method()).toBe('POST')
  await expect(page.getByRole('button', { name: /Remove saved line/i }).first()).toBeVisible({ timeout: 10_000 })

  const fav = await page.request.get('/api/quotes/favorites')
  expect(fav.ok()).toBeTruthy()
  const favIds = await fav.json()
  expect(Array.isArray(favIds) && favIds.length).toBeTruthy()

  await page.reload()
  await expect(page.getByRole('button', { name: /Remove saved line/i }).first()).toBeVisible({ timeout: 20_000 })
  const savedTabs = page.locator('button.haven-quotes__saved-btn')
  const tabCount = await savedTabs.count()
  let openedSaved = false
  for (let i = 0; i < tabCount; i += 1) {
    if (await savedTabs.nth(i).isVisible()) {
      await savedTabs.nth(i).click()
      openedSaved = true
      break
    }
  }
  expect(openedSaved).toBeTruthy()
  await expect(page.getByRole('heading', { name: /^Saved$/i })).toBeVisible()

  const del = page.waitForRequest((req) => req.method() === 'DELETE' && req.url().includes('/api/quotes/favorites'))
  await page.getByRole('button', { name: /Remove saved line/i }).first().click()
  await del
  await expect.poll(async () => {
    const after = await page.request.get('/api/quotes/favorites')
    const ids = await after.json()
    return Array.isArray(ids) ? ids.length : -1
  }).toBe(0)

  const otherSession = await withSynthClient(async (client) => {
    const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL_B])
    return found.rows[0]
  })
  const runtime = loadRuntime()
  const otherToken = signToken({ id: otherSession.id, email: otherSession.email })
  const origin = process.env.PLAYWRIGHT_BASE_URL || runtime.origin
  const otherFav = await page.request.get(`${origin}/api/quotes/favorites`, {
    headers: { cookie: `hs_session=${otherToken}` },
  })
  expect(otherFav.ok()).toBeTruthy()
  const otherIds = await otherFav.json()
  expect(otherIds).not.toEqual(favIds)

  const retired = await page.request.post('/api/quotes/read', { data: { quoteId: favIds[0] } })
  expect(retired.status()).toBe(410)
})

const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'stay off production')

const SHOT = path.join(__dirname, '../../docs/phase3/p36/screenshots')

const LONG =
  'You can miss someone and still know the relationship was not safe for you. Wanting them back does not mean you were wrong to leave. It means the bond was real. The work now is to keep the boundary you already named, even on the nights it feels lonely.'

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

test.describe('P3.6 genuine before captures', () => {
  test.skip(true, 'genuine before captures already saved under docs/phase3/p36/screenshots')
  test.use({ storageState: { cookies: [], origins: [] } })

  test('desktop before empty, collection, chat', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === 'mobile', 'desktop shots')
    await page.goto('/moments')
    await acceptGuestTerms(page)
    await expect(page.getByRole('heading', { name: 'Moments' })).toBeVisible({ timeout: 20_000 })
    await shot(page, 'before-desktop-empty')

    await page.evaluate(
      ({ long, key }) => {
        const now = Date.now()
        const rows = [
          {
            id: 'guest-before-1',
            text: 'You can miss someone and still keep the boundary you named.',
            source: 'response',
            conversationId: null,
            createdAt: new Date(now - 86400000).toISOString(),
            conversationAvailable: false,
            guest: true,
          },
          {
            id: 'guest-before-2',
            text: long,
            source: 'response',
            conversationId: null,
            createdAt: new Date(now).toISOString(),
            conversationAvailable: false,
            guest: true,
          },
          {
            id: 'guest-before-3',
            text: 'That jealousy was information, not a verdict on your worth.',
            source: 'excerpt',
            conversationId: null,
            createdAt: new Date(now - 3600000).toISOString(),
            conversationAvailable: false,
            guest: true,
          },
        ]
        localStorage.setItem(key, JSON.stringify(rows))
      },
      { long: LONG, key: 'parle.moments.guest.v1' },
    )
    await page.reload()
    await expect(page.getByText(/miss someone and still keep/i)).toBeVisible()
    await shot(page, 'before-desktop-collection')

    await page.goto('/chat')
    await acceptGuestTerms(page)
    await expect(page.getByPlaceholder(/on your mind/i)).toBeVisible({
      timeout: 20_000,
    })
    await shot(page, 'before-desktop-chat')
  })

  test('mobile before empty and collection', async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'mobile', 'mobile shots')
    await page.goto('/moments')
    await acceptGuestTerms(page)
    await expect(page.getByRole('heading', { name: 'Moments' })).toBeVisible({ timeout: 20_000 })
    await shot(page, 'before-mobile-empty')

    await page.evaluate((long) => {
      localStorage.setItem(
        'parle.moments.guest.v1',
        JSON.stringify([
          {
            id: 'guest-m-1',
            text: long,
            source: 'response',
            conversationId: null,
            createdAt: new Date().toISOString(),
            conversationAvailable: false,
            guest: true,
          },
        ]),
      )
    }, LONG)
    await page.reload()
    await expect(page.getByText(/You can miss someone/i)).toBeVisible()
    await shot(page, 'before-mobile-collection')
  })
})

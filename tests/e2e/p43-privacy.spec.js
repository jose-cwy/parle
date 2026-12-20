const { test, expect } = require('@playwright/test')
const { waitForChatReady, composer } = require('./helpers/chatReady')
const { cookieLogin } = require('./helpers/p38bRuntime')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P4.3 stays off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'

function prefix(testInfo) {
  return testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
}

async function freshGuest(page) {
  await page.goto('/chat', { waitUntil: 'domcontentloaded' })
  await page.evaluate(async () => {
    sessionStorage.removeItem('parle_guest_consent')
    localStorage.removeItem('parle_onboarding_answered')
    indexedDB.deleteDatabase('parle-guest')
  })
  await page.goto('/chat', { waitUntil: 'domcontentloaded' })
  await composer(page).waitFor({ timeout: 45_000 })
}

test.describe('P4.3 privacy journeys', () => {
  test('guest consent is accurate and crisis remains reachable', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    await freshGuest(page)
    const banner = page.getByRole('region', { name: 'Terms and data use notice' })
    await expect(banner).toBeVisible()
    await expect(banner).toContainText(/AI provider/)
    await expect(banner).not.toContainText(/Anonymised chats may be used to improve our AI/)
    await expect(banner.getByRole('link', { name: 'Privacy' })).toBeVisible()
    await banner.getByRole('button', { name: 'Got it' }).click()
    await composer(page).fill("i don't want to be here anymore")
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/SOS 1767/)).toBeVisible({ timeout: 30_000 })
    await expect(page.getByRole('button', { name: /skip onboarding/i })).toHaveCount(0)
    const privacyIcon = page.getByRole('button', { name: 'Privacy and safety details' })
    const privacyLabel = page.getByRole('button', { name: /Private space/i })
    const privacy = (await privacyIcon.first().isVisible().catch(() => false))
      ? privacyIcon.first()
      : privacyLabel.first()
    await privacy.click()
    const dialog = page.getByRole('dialog', { name: 'Privacy and safety' })
    await expect(dialog).toBeVisible()
    await expect(dialog).toContainText(/AI provider/)
    await expect(dialog).toContainText(/not anonymous/)
    await expect(dialog).toContainText(/1771/)
    await page.screenshot({
      path: `docs/phase4/p43/browser/${prefix(testInfo)}-guest-consent-crisis.png`,
      fullPage: false,
    })
  })

  test('privacy and terms pages remove unsupported claims', async ({ page }) => {
    test.setTimeout(60_000)
    await page.goto('/privacy')
    await expect(page.getByRole('heading', { name: 'Privacy', exact: true })).toBeVisible()
    const privacyBody = await page.locator('body').innerText()
    expect(privacyBody).toMatch(/not anonymous/i)
    expect(privacyBody).toMatch(/OpenAI/)
    expect(privacyBody).not.toMatch(/Anonymised chats may be used/)
    expect(privacyBody).toMatch(/does not claim that conversations are never retained/i)
    await page.goto('/terms')
    const termsBody = await page.locator('body').innerText()
    expect(termsBody).not.toMatch(/anonymised conversation/i)
    expect(termsBody).toMatch(/encrypted server-side guest record/i)
  })

  test('guest Moments and Chapters privacy copy match storage', async ({ page }) => {
    test.setTimeout(90_000)
    await page.goto('/moments')
    await expect(page.getByText(/Guest Moments stay in this browser without application-level encryption/i)).toBeVisible({
      timeout: 20_000,
    })
    await page.goto('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    await composer(page).fill('I need a quiet place to put this down')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/I need a quiet place|quiet place/i).first()).toBeVisible({ timeout: 30_000 })
    const skip = page.getByRole('button', { name: /skip onboarding/i })
    if (await skip.isVisible().catch(() => false)) await skip.click()
    await page.getByRole('button', { name: 'Conversation options' }).click()
    await page.getByRole('button', { name: 'Delete conversation' }).click()
    await expect(page.getByText(/removed from this browser/i)).toBeVisible()
    await expect(page.getByText(/Server-side guest records/i)).toBeVisible()
    await page.getByRole('button', { name: 'Cancel' }).click()
    await cookieLogin(page, EMAIL)
    await page.goto('/chapters')
    await expect(page.getByText(/Nothing is uploaded until you choose Save/i)).toBeVisible({ timeout: 20_000 })
    await expect(page.getByText(/unsaved recording can be lost/i)).toBeVisible()
  })

  test('memory settings describe pause rather than deletion', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    await cookieLogin(page, EMAIL)
    await page.goto('/dashboard')
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible({ timeout: 30_000 })
    if (testInfo.project.name === 'mobile') {
      await page.getByRole('button', { name: 'Account menu' }).click()
      await page.getByRole('menuitem', { name: 'Settings' }).click()
    } else {
      await page.getByRole('button', { name: 'Settings' }).first().click()
    }
    await expect(page.getByRole('switch', { name: /Remember my conversations/i })).toBeVisible({ timeout: 15_000 })
    await expect(page.getByText(/does not delete chats or notes already stored/i)).toBeVisible()
    await expect(page.getByText(/original conversation can still contain it/i)).toBeVisible()
    await expect(page.getByRole('link', { name: 'Privacy notice' })).toBeVisible()

    const memory = page.getByRole('switch', { name: /Remember my conversations/i })
    const personalisation = page.getByRole('switch', { name: /Personalise my experience/i })
    const originalMemory = await memory.getAttribute('aria-checked')
    const originalPersonalisation = await personalisation.getAttribute('aria-checked')

    async function setSwitch(control, on) {
      const want = on ? 'true' : 'false'
      if ((await control.getAttribute('aria-checked')) !== want) await control.click()
      await expect(control).toHaveAttribute('aria-checked', want, { timeout: 10_000 })
    }

    await setSwitch(memory, true)
    await setSwitch(personalisation, true)
    await expect(page.getByText(/may keep a last-session note and learn people or situation details/i).first()).toBeVisible()

    await setSwitch(personalisation, false)
    await expect(page.getByText(/will not extract people or situation facts/i)).toBeVisible()

    await setSwitch(memory, false)
    await setSwitch(personalisation, true)
    await expect(page.getByText(/will not remember earlier chats or extract people/i)).toBeVisible()

    await setSwitch(personalisation, false)
    await expect(page.getByText(/will not keep a last-session note, extract people, or personalise reply style/i)).toBeVisible()

    await setSwitch(memory, originalMemory === 'true')
    await setSwitch(personalisation, originalPersonalisation === 'true')

    await page.getByRole('button', { name: /Delete my account/i }).click()
    await expect(page.getByText(/Guest chats left in a browser/i)).toBeVisible()
    await expect(page.getByRole('button', { name: 'Delete account' })).toBeVisible()
  })

  test('login and register expose Privacy and Terms', async ({ page }) => {
    await page.goto('/login')
    await expect(page.getByRole('link', { name: 'Privacy' })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Terms' })).toBeVisible()
    await page.goto('/register')
    await expect(page.getByRole('link', { name: 'Privacy', exact: true })).toBeVisible()
    await expect(page.getByRole('link', { name: 'Open Privacy notice' })).toBeVisible()
  })
})

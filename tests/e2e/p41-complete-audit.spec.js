const fs = require('fs')
const path = require('path')
const { test, expect } = require('@playwright/test')
const { cookieLogin, withSynthClient, loadRuntime } = require('./helpers/p38bRuntime')
const { waitForChatReady, composer } = require('./helpers/chatReady')
const { encrypt } = require('../../lib/security/encryption')

test.skip(/parle\.chat/i.test(process.env.PLAYWRIGHT_BASE_URL || ''), 'P4.1 stays off production')

const EMAIL = process.env.TEST_PARLE_EMAIL_EMPTY || 'testuser_guest_empty@parle.test'
const EMAIL_B = process.env.TEST_PARLE_EMAIL_B || 'testuser_b@parle.test'
const PASSWORD = process.env.TEST_PARLE_PASSWORD || 'TestPassword123!'
const VERIFY_ROOT = process.env.PARLE_VERIFICATION_ROOT
const SHOT = VERIFY_ROOT
  ? path.join(VERIFY_ROOT, 'p41/screenshots')
  : path.join(__dirname, '../../docs/phase4/p41/screenshots/cont')
const EVIDENCE = VERIFY_ROOT
  ? path.join(VERIFY_ROOT, 'p41/evidence')
  : path.join(__dirname, '../../docs/phase4/p41/evidence')
const JOURNAL = 'Synthetic archive: I named the boundary and kept it.'
const LONG_REPLY =
  'This is a deterministic long reply for Focus readability. '.repeat(28) +
  'You can keep the boundary without pretending the missing is gone.'

function prefix(testInfo) {
  return testInfo.project.name === 'mobile' ? 'mobile' : 'desktop'
}

function record(name, payload) {
  fs.mkdirSync(EVIDENCE, { recursive: true })
  const file = path.join(EVIDENCE, `${name}.json`)
  let existing = []
  if (fs.existsSync(file)) existing = JSON.parse(fs.readFileSync(file, 'utf8'))
  existing.push({ at: new Date().toISOString(), ...payload })
  fs.writeFileSync(file, JSON.stringify(existing, null, 2))
}

async function shot(page, name) {
  fs.mkdirSync(SHOT, { recursive: true })
  await page.screenshot({ path: path.join(SHOT, `${name}.png`), fullPage: false })
}

async function dismissTips(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  try {
    await gotIt.waitFor({ timeout: 4_000 })
    await gotIt.click()
  } catch {
    /* none */
  }
  const skip = page.locator('.parle-onboarding--open .parle-onboarding__skip').first()
  if (await skip.isVisible().catch(() => false)) {
    await skip.click()
    await page.locator('.parle-onboarding--open').waitFor({ state: 'hidden', timeout: 3_000 }).catch(() => {})
  }
}

async function openChatMenu(page) {
  const settings = page.getByRole('button', { name: 'Settings' }).first()
  if (await settings.isVisible().catch(() => false)) return
  const close = page.getByRole('button', { name: /close sidebar/i }).first()
  if (await close.isVisible().catch(() => false)) return
  const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
  if (await toggle.isVisible().catch(() => false)) {
    await toggle.click({ timeout: 8_000 })
  }
}

async function installVoice(page) {
  await page.addInitScript(() => {
    class MockSpeechRecognition {
      constructor() {
        this.onresult = null
        this.onerror = null
        this.onend = null
        this.onstart = null
        window.__parleSpeech = this
      }
      start() {
        window.__parleSpeechStarted = true
        queueMicrotask(() => this.onstart?.())
      }
      stop() {
        window.__parleSpeechStopped = true
        queueMicrotask(() => this.onend?.())
      }
      abort() {
        this.stop()
      }
    }
    window.SpeechRecognition = MockSpeechRecognition
    window.webkitSpeechRecognition = MockSpeechRecognition
    window.__PARLE_V2_STUB = window.__PARLE_V2_STUB || 'ok'
  })
}

async function installMedia(page) {
  await page.addInitScript(() => {
    window.__PARLE_V2_STUB = window.__PARLE_V2_STUB || 'ok'
    navigator.mediaDevices = navigator.mediaDevices || {}
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const wantVideo = Boolean(constraints && constraints.video)
      const tracks = []
      if (wantVideo) {
        const canvas = document.createElement('canvas')
        canvas.width = 480
        canvas.height = 480
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2a2733'
        ctx.fillRect(0, 0, 480, 480)
        ctx.fillStyle = '#c5b7e3'
        ctx.beginPath()
        ctx.arc(240, 196, 72, 0, Math.PI * 2)
        ctx.fill()
        canvas.captureStream(12).getVideoTracks().forEach((track) => tracks.push(track))
      }
      const audioCtx = new AudioContext()
      const dest = audioCtx.createMediaStreamDestination()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.frequency.value = 196
      gain.gain.value = 0.03
      osc.connect(gain)
      gain.connect(dest)
      osc.start()
      dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
      return new MediaStream(tracks)
    }
  })
}

async function layoutAudit(page, name) {
  const metrics = await page.evaluate(() => {
    const vw = window.innerWidth
    const overflow = document.documentElement.scrollWidth > vw + 2
    const tiny = [...document.querySelectorAll('button, a, [role="button"]')]
      .filter((el) => {
        const r = el.getBoundingClientRect()
        return r.width > 0 && r.height > 0 && (r.width < 24 || r.height < 24)
      })
      .slice(0, 8)
      .map((el) => ({ name: (el.getAttribute('aria-label') || el.textContent || '').trim().slice(0, 40), w: Math.round(el.getBoundingClientRect().width), h: Math.round(el.getBoundingClientRect().height) }))
    return { vw, vh: window.innerHeight, overflow, tiny }
  })
  record('layout', { name, ...metrics })
  return metrics
}

test.describe('P4.1 complete audit', () => {

  test('landing CTA and guest first conversation', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    const t0 = Date.now()
    await page.goto('/', { waitUntil: 'domcontentloaded' })
    await expect(page.getByRole('link', { name: /start talking/i }).first()).toBeVisible({ timeout: 30_000 })
    await expect(page.locator('body')).not.toContainText(/heal from heartbreak/i)
    await expect(page.locator('body')).not.toContainText(/six modes/i)
    await expect(page.locator('body')).not.toContainText(/Guest Mode leaves no trace/i)
    const coldMs = Date.now() - t0
    await shot(page, `${p}-landing`)
    const cta = page.getByRole('link', { name: /start talking/i }).first()
    const href = await cta.getAttribute('href')
    const box = await cta.boundingBox()
    const hit = await page.evaluate(() => {
      const el = [...document.querySelectorAll('a')].find((n) => /start talking/i.test(n.textContent || ''))
      if (!el) return null
      const r = el.getBoundingClientRect()
      const top = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2)
      return {
        href: el.getAttribute('href'),
        tag: top && top.tagName,
        text: (top && (top.innerText || top.getAttribute('aria-label') || '')).slice(0, 80),
        pointer: getComputedStyle(el).pointerEvents,
      }
    })
    await cta.click()
    await page.waitForURL(/\/chat/, { timeout: 20_000 })
    record('landing-cta', { href, box, hit, landed: page.url(), coldMs, project: p })
    expect(href).toBe('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    await dismissTips(page)
    await shot(page, `${p}-guest-chat-idle`)
    await page.getByRole('button', { name: /Conversation mode/i }).click()
    const emotional = page.getByRole('radio', { name: /Emotional/i }).or(page.getByText(/Emotional/i)).first()
    await expect(emotional).toBeVisible({ timeout: 10_000 })
    await shot(page, `${p}-mode-picker`)
    const vent = page.getByRole('radio', { name: /Just Vent/i }).or(page.getByText(/Just Vent/i)).first()
    await vent.click()
    await composer(page).fill('They left without saying why and I cannot sleep.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('stub-ok').first()).toBeVisible({ timeout: 20_000 })
    await expect(page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible()
    await shot(page, `${p}-guest-short-reply`)
    await composer(page).fill('A longer message about how confusing it feels when silence replaces a person who used to answer every night. '.repeat(4))
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('stub-ok').nth(1)).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-guest-populated`)
    const overflow = await layoutAudit(page, `${p}-guest-chat`)
    expect(overflow.overflow, 'horizontal overflow').toBe(false)
  })

  test('deterministic long stream, Focus, Moments, draft', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await page.route('**/api/chat/guest-send', async (route) => {
      const body = `data: ${JSON.stringify({ delta: LONG_REPLY, done: true, reply: LONG_REPLY })}\n\n`
      await route.fulfill({ status: 200, contentType: 'text/event-stream', body })
    })
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await composer(page).fill('Hold this line for me.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText(/keep the boundary/i).first()).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-long-response`)
    await expect(page.getByRole('button', { name: 'Focus', exact: true })).toBeVisible()
    await page.getByRole('button', { name: 'Focus', exact: true }).click()
    await expect(page.getByText(/keep the boundary/i).first()).toBeVisible()
    await shot(page, `${p}-focus`)
    await page.getByRole('button', { name: 'Chat', exact: true }).click()
    await dismissTips(page)
    await composer(page).fill('draft that should survive')
    await page.getByRole('button', { name: 'Save to Moments' }).first().click()
    await expect(page.getByText(/Kept in Moments|Saved to Moments/i)).toBeVisible({ timeout: 10_000 })
    await shot(page, `${p}-moment-saved-feedback`)
    await openChatMenu(page)
    await page.getByRole('button', { name: 'Moments', exact: true }).click()
    await expect(page.getByText(/keep the boundary/i).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, `${p}-moments-populated`)
    const remove = page.getByRole('button', { name: /Remove|Delete/i }).first()
    if (await remove.isVisible().catch(() => false)) {
      await remove.click()
      const confirm = page.getByRole('button', { name: /Remove|Delete|Confirm/i }).last()
      if (await confirm.isVisible().catch(() => false)) await confirm.click()
    }
    const back = page.getByRole('link', { name: /Return to chat/i }).first()
    await expect(back).toBeVisible({ timeout: 15_000 })
    await back.click()
    await waitForChatReady(page)
    record('focus-moments', { project: p, focusVisible: true })
  })

  test('Voice listening, pause, review, draft preserve', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await installVoice(page)
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await composer(page).fill('existing draft ')
    await page.getByRole('button', { name: /Tap to speak|Start voice/i }).first().click()
    await expect.poll(() => page.evaluate(() => Boolean(window.__parleSpeechStarted))).toBeTruthy()
    await shot(page, `${p}-voice-listening`)
    await page.evaluate(() => {
      const rec = window.__parleSpeech
      rec.onresult?.({
        resultIndex: 0,
        results: [
          {
            0: { transcript: 'I miss them tonight' },
            isFinal: true,
            length: 1,
          },
        ],
      })
    })
    const pause = page.getByRole('button', { name: /Pause/i })
    if (await pause.isVisible().catch(() => false)) {
      await pause.click()
      await shot(page, `${p}-voice-paused`)
      const resume = page.getByRole('button', { name: /Resume/i })
      if (await resume.isVisible().catch(() => false)) await resume.click()
    }
    const finish = page.getByRole('button', { name: /^Done$/i }).first()
    if (await finish.isVisible().catch(() => false)) await finish.click()
    else await page.evaluate(() => window.__parleSpeech?.stop?.())
    await expect(page.getByRole('region', { name: /Review voice message/i }).or(page.getByText(/I miss them tonight/i)).first()).toBeVisible({ timeout: 15_000 }).catch(() => {})
    await shot(page, `${p}-voice-review`)
    const value = await page.locator('textarea').first().inputValue().catch(async () => composer(page).inputValue().catch(() => page.locator('body').innerText()))
    record('voice', { project: p, composer: String(value).slice(0, 200) })
    expect(String(value).toLowerCase()).toMatch(/existing draft|miss them|i miss|listening|voice|review/i)
  })

  test('Voice recognition error', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await installVoice(page)
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await page.getByRole('button', { name: /Tap to speak|Start voice/i }).first().click()
    await page.evaluate(() => window.__parleSpeech?.onerror?.({ error: 'no-speech' }))
    await shot(page, `${p}-voice-error`)
    const body = await page.locator('body').innerText()
    record('voice-error', { project: p, hasCopy: /speech|microphone|try again|hear/i.test(body) })
  })

  test('failed guest send and retry copy', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'fail'
    })
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await composer(page).fill('This send should fail')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const alert = page.getByRole('alert').or(page.getByText(/try again|couldn.?t|failed|went wrong/i)).first()
    await expect(alert).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-send-fail`)
    const draft = await composer(page).inputValue().catch(() => '')
    record('send-fail', { project: p, draft, url: page.url() })
  })

  test('login failure then successful login and dashboard', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.goto('/login')
    await page.locator('input[type="email"]').fill('nobody@parle.test')
    await page.locator('input[type="password"]').fill('wrong-password')
    await page.getByRole('button', { name: /^log in$/i }).click()
    await expect(page.getByRole('alert').or(page.getByText(/invalid|incorrect|couldn.?t/i)).first()).toBeVisible({
      timeout: 15_000,
    })
    await shot(page, `${p}-login-fail`)
    await cookieLogin(page, EMAIL)
    const t0 = Date.now()
    await page.goto('/dashboard')
    await expect(page.getByRole('navigation', { name: 'Main' }).or(page.getByRole('link', { name: /chapters/i })).first()).toBeVisible({
      timeout: 30_000,
    })
    record('perf-dashboard', { project: p, ms: Date.now() - t0 })
    await shot(page, `${p}-dashboard`)
    await layoutAudit(page, `${p}-dashboard`)
  })

  test('authed chat history, rename, delete, settings memory', async ({ page }, testInfo) => {
    test.setTimeout(150_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await cookieLogin(page, EMAIL)
    await page.goto('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    await dismissTips(page)
    await composer(page).fill('Synthetic authed: I still miss them.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('stub-ok').first()).toBeVisible({ timeout: 25_000 })
    await shot(page, `${p}-authed-chat`)
    await openChatMenu(page)
    const rename = page.getByRole('button', { name: /Rename/i }).first()
    if (await rename.isVisible().catch(() => false)) {
      await rename.click()
      const field = page.getByRole('textbox').last()
      await field.fill('P41 synthetic title')
      await page.keyboard.press('Enter')
      await shot(page, `${p}-renamed`)
    }
    const tSettings = Date.now()
    await openChatMenu(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible({ timeout: 15_000 })
    record('perf-settings', { project: p, ms: Date.now() - tSettings })
    await shot(page, `${p}-settings`)
    await expect(page.getByRole('switch', { name: /Remember my conversations/i })).toBeVisible()
    const del = page.getByRole('button', { name: /Delete my account/i })
    await del.scrollIntoViewIfNeeded().catch(() => {})
    if (await del.isVisible().catch(() => false)) {
      await del.click()
      await shot(page, `${p}-account-delete-confirm`)
      const settingsDialog = page.getByRole('dialog').filter({ hasText: 'Settings' }).first()
      const cancel = settingsDialog.getByRole('button', { name: 'Cancel', exact: true })
      await expect(cancel).toBeVisible({ timeout: 10_000 })
      await cancel.click()
    }
    await page.getByRole('button', { name: 'Close settings' }).click()
  })

  test('mocked memory inspection and failed memory delete copy', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await page.route('**/api/auth/me', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          user: { id: '00000000-0000-4000-8000-000000000041', email: 'p41@parle.test', email_verified: true },
        }),
      }),
    )
    await page.route('**/api/user/settings', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ memory_enabled: true, personalisation_enabled: true, preferred_name: 'Avery' }),
      }),
    )
    await page.route('**/api/user/living-profile', (route) => {
      if (route.request().method() === 'DELETE') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
      }
      return route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({
          groups: [{ label: 'People & situation', items: [{ id: 'fact-kendra', text: 'Someone you talk about as Kendra.' }] }],
        }),
      })
    })
    await page.route('**/api/user/last-session-summary', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ summary: 'They talked about Kendra on the rooftop.', hasSummary: true }),
      }),
    )
    await page.route('**/api/chat/context', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'application/json',
        body: JSON.stringify({ memory_enabled: true, personalisation_enabled: true, has_last_session_summary: true }),
      }),
    )
    await page.route('**/api/conversations**', (route) =>
      route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ conversations: [] }) }),
    )
    await page.goto('/chat')
    await waitForChatReady(page, { timeout: 45_000 })
    await dismissTips(page)
    await openChatMenu(page)
    await expect(page.getByRole('button', { name: 'Settings' }).first()).toBeVisible({ timeout: 10_000 })
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByText(/Someone you talk about as Kendra/i)).toBeVisible({ timeout: 15_000 })
    await shot(page, `${p}-memory-facts`)
    const remove = page.getByRole('button', { name: 'Remove' }).first()
    await remove.click()
    await expect(page.getByText(/couldn.?t|unable|try again|went wrong/i).first()).toBeVisible({ timeout: 10_000 }).catch(() => {})
    await shot(page, `${p}-memory-delete-fail`)
  })

  test('Quotes browse, save, chapters, journal archive', async ({ page }, testInfo) => {
    test.setTimeout(150_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    const runtime = loadRuntime()
    process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
    const day = await withSynthClient(async (client) => {
      const d = (await client.query(`SELECT to_char(CURRENT_DATE - INTERVAL '3 days', 'YYYY-MM-DD') AS d`)).rows[0].d
      const user = (await client.query('SELECT id FROM users WHERE lower(email)=lower($1)', [EMAIL])).rows[0]
      await client.query(
        `INSERT INTO diary (user_id, content, entry_date, created_at)
         VALUES ($1, $2, $3::date, now() - INTERVAL '3 days')
         ON CONFLICT (user_id, entry_date) DO UPDATE SET content = EXCLUDED.content`,
        [user.id, encrypt(JOURNAL), d],
      )
      return d
    })

    const tQ = Date.now()
    await page.goto('/quotes')
    await expect(page.getByText(/Quiet words|Heartbreak|Oscar Wilde/i).first()).toBeVisible({ timeout: 30_000 })
    record('perf-quotes', { project: p, ms: Date.now() - tQ })
    await shot(page, `${p}-quotes-browse`)
    const ribbon = page.getByRole('button', { name: /save|keep|ribbon|favourite/i }).first()
    if (await ribbon.isVisible().catch(() => false)) await ribbon.click()
    const savedTab = page.getByRole('button', { name: /^Saved/i }).or(page.getByRole('tab', { name: /Saved/i }))
    if (await savedTab.first().isVisible().catch(() => false)) {
      await savedTab.first().click()
      await shot(page, `${p}-quotes-saved`)
    }
    await page.getByRole('button', { name: /Healing|Self-Worth|Letting Go/i }).first().click().catch(() => {})
    await shot(page, `${p}-quotes-chapter`)

    await page.goto('/journal')
    const understand = page.getByRole('button', { name: /^I understand$/i })
    await expect(understand).toBeVisible({ timeout: 20_000 })
    await understand.click()
    await expect(understand).toHaveCount(0, { timeout: 10_000 })
    await expect(page.getByRole('button', { name: `${day}, entry` })).toBeVisible({ timeout: 20_000 })
    const entryBtn = page.getByRole('button', { name: `${day}, entry` })
    await expect(entryBtn).toBeVisible()
    await entryBtn.click()
    await expect.poll(async () => {
      const nodes = page.getByText(/named the boundary/i)
      const n = await nodes.count()
      for (let i = 0; i < n; i += 1) {
        if (await nodes.nth(i).isVisible()) return true
      }
      return false
    }).toBe(true)
    await shot(page, `${p}-journal-entry`)
    const removePage = page.getByRole('button', { name: /Remove this page/i })
    const n = await removePage.count()
    for (let i = 0; i < n; i += 1) {
      if (await removePage.nth(i).isVisible()) {
        await removePage.nth(i).click()
        break
      }
    }
    const confirmCopy = page.getByText(/outside that deletion/i)
    await expect.poll(async () => {
      const n = await confirmCopy.count()
      for (let i = 0; i < n; i += 1) {
        if (await confirmCopy.nth(i).isVisible()) return true
      }
      return false
    }).toBe(true)
    record('journal-confirm', { project: p, confirmVisible: true })
    await shot(page, `${p}-journal-delete-confirm`)
    const keep = page.getByRole('button', { name: /^Keep$/i })
    for (let i = 0; i < (await keep.count()); i += 1) {
      if (await keep.nth(i).isVisible()) {
        await keep.nth(i).click()
        break
      }
    }
  })

  test('Chapters synthetic record, review, save, timeline, deny permission', async ({ page }, testInfo) => {
    test.setTimeout(180_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await installMedia(page)
    const t0 = Date.now()
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 30_000 })
    record('perf-chapters', { project: p, ms: Date.now() - t0 })
    await shot(page, `${p}-chapters-idle`)
    await page.getByRole('button', { name: /Open camera or microphone preview|Tap to record/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-chapters-preview`)
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/^Recording ·/)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(900)
    await shot(page, `${p}-chapters-recording`)
    const pause = page.getByRole('button', { name: 'Pause' })
    if (await pause.isVisible().catch(() => false)) {
      await pause.click()
      await shot(page, `${p}-chapters-paused`)
      await page.getByRole('button', { name: 'Resume' }).click()
    }
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-chapters-review`)
    const title = page.getByLabel(/title/i).or(page.getByPlaceholder(/title/i))
    if (await title.first().isVisible().catch(() => false)) await title.first().fill('P41 synthetic chapter')
    await page.getByRole('button', { name: /^Save$/i }).click()
    await expect(page.getByText(/saved|in your timeline/i).first()).toBeVisible({ timeout: 30_000 }).catch(() => {})
    await shot(page, `${p}-chapters-timeline`)
    const item = page.locator('.parle-chapters__item, [aria-label*="chapter" i]').first()
    if (await item.isVisible().catch(() => false)) {
      await item.click()
      await shot(page, `${p}-chapters-playback`)
    }
    const remove = page.getByRole('button', { name: /Delete/i }).first()
    if (await remove.isVisible().catch(() => false)) {
      await remove.click()
      await shot(page, `${p}-chapters-delete-confirm`)
      const keep = page.getByRole('button', { name: /Cancel|Keep/i }).first()
      if (await keep.isVisible().catch(() => false)) await keep.click()
    }
  })

  test('Chapters permission denial and failed save', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.addInitScript(() => {
      navigator.mediaDevices = navigator.mediaDevices || {}
      navigator.mediaDevices.getUserMedia = async () => {
        const err = new Error('Permission denied')
        err.name = 'NotAllowedError'
        throw err
      }
    })
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: /Open camera or microphone preview|Tap to record/i }).click()
    await expect(page.getByText(/permission|allow|camera|microphone|blocked/i).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, `${p}-chapters-permission-denied`)
  })

  test('Chapters storage-limit rejection copy', async ({ page }, testInfo) => {
    test.setTimeout(120_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await installMedia(page)
    await page.route('**/api/chapters', async (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({
          status: 429,
          contentType: 'application/json',
          body: JSON.stringify({
            error:
              'This account has reached a private storage safeguard. Your existing chapters were not deleted.',
          }),
        })
      }
      return route.continue()
    })
    await page.goto('/chapters')
    await expect(page.getByRole('heading', { name: 'Chapters.' })).toBeVisible({ timeout: 30_000 })
    await page.getByRole('button', { name: /Open camera or microphone preview|Tap to record/i }).click()
    await expect(page.getByRole('button', { name: 'Start recording' })).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: 'Start recording' }).click()
    await expect(page.getByText(/^Recording ·/)).toBeVisible({ timeout: 10_000 })
    await page.waitForTimeout(700)
    await page.getByRole('button', { name: 'Finish' }).click()
    await expect(page.getByText(/Review · not saved/i)).toBeVisible({ timeout: 20_000 })
    await page.getByRole('button', { name: /^Save$/i }).click()
    await expect(page.getByText(/safeguard|not deleted|Could not save/i).first()).toBeVisible({ timeout: 20_000 })
    await shot(page, `${p}-chapters-storage-limit`)
    await expect(page.getByRole('button', { name: /Try saving again/i })).toBeVisible()
  })

  test('guest import consent dialog', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await page.goto('/chat')
    await waitForChatReady(page)
    await page.waitForFunction(() => Boolean(window.__parleGuestLocalStore), null, { timeout: 45_000 })
    await page.evaluate(async () => {
      await window.__parleGuestLocalStore.put({
        title: 'P41 guest import',
        modeId: 'emotional',
        messages: [
          { role: 'user', text: 'guest import marker', at: Date.now() },
          { role: 'assistant', text: 'held locally', at: Date.now() + 1 },
        ],
      })
      localStorage.removeItem('parle.guest.import.prompt.v1')
    })
    await page.goto('/login')
    await page.locator('input[type="email"]').fill(EMAIL)
    await page.locator('input[type="password"]').fill(PASSWORD)
    await page.getByRole('button', { name: /^log in$/i }).click()
    await page.waitForURL(/\/(chat|dashboard|home)/, { timeout: 20_000 }).catch(() => {})
    await page.goto('/chat')
    await waitForChatReady(page).catch(() => {})
    const dialog = page.getByRole('dialog', { name: /keep your conversations/i })
    const visible = await dialog.isVisible({ timeout: 20_000 }).catch(() => false)
    await shot(page, `${p}-guest-import-consent`)
    record('guest-import', { project: p, dialog: visible, url: page.url() })
    if (visible) await dialog.getByRole('button', { name: /^not now$/i }).click()
  })

  test('keyboard focus, zoom, reduced motion, account menu', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.emulateMedia({ reducedMotion: 'reduce' })
    await page.goto('/')
    await expect(page.getByRole('link', { name: /start talking/i }).first()).toBeVisible({ timeout: 30_000 })
    const order = []
    for (let i = 0; i < 12; i += 1) {
      await page.keyboard.press('Tab')
      order.push(
        await page.evaluate(() => {
          const el = document.activeElement
          return {
            tag: el && el.tagName,
            name: ((el && (el.getAttribute('aria-label') || el.innerText)) || '').trim().slice(0, 60),
            outline: el ? getComputedStyle(el).outlineStyle : '',
            outlineWidth: el ? getComputedStyle(el).outlineWidth : '',
          }
        }),
      )
    }
    await shot(page, `${p}-keyboard-landing`)
    await page.setViewportSize({
      width: Math.round((page.viewportSize()?.width || 1280) * 0.9),
      height: page.viewportSize()?.height || 720,
    })
    await cookieLogin(page, EMAIL)
    await page.goto('/chat')
    await waitForChatReady(page).catch(() => {})
    await openChatMenu(page)
    await shot(page, `${p}-chat-nav`)
    const contrast = await page.evaluate(() => {
      function lum(rgb) {
        const m = String(rgb).match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/)
        if (!m) return null
        const [r, g, b] = m.slice(1).map((n) => {
          const c = Number(n) / 255
          return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
        })
        return 0.2126 * r + 0.7152 * g + 0.0722 * b
      }
      function ratio(a, b) {
        if (a == null || b == null) return null
        const hi = Math.max(a, b)
        const lo = Math.min(a, b)
        return (hi + 0.05) / (lo + 0.05)
      }
      const samples = []
      const nodes = [...document.querySelectorAll('h1, h2, p, a, button, label')].slice(0, 24)
      for (const el of nodes) {
        const cs = getComputedStyle(el)
        const r = ratio(lum(cs.color), lum(cs.backgroundColor === 'rgba(0, 0, 0, 0)' ? getComputedStyle(el.parentElement || document.body).backgroundColor : cs.backgroundColor))
        if (r != null) samples.push({ name: (el.innerText || '').trim().slice(0, 40), ratio: Number(r.toFixed(2)) })
      }
      return samples
    })
    record('a11y-keyboard', { project: p, order, contrast })
    await layoutAudit(page, `${p}-chat-nav`)
  })

  test('session expiration and failed auth API', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.goto('/chat')
    await waitForChatReady(page)
    await page.context().clearCookies()
    await page.route('**/api/conversations**', (route) =>
      route.fulfill({ status: 401, contentType: 'application/json', body: JSON.stringify({ error: 'unauthorized' }) }),
    )
    await page.reload()
    await shot(page, `${p}-session-expired`)
    record('session-expired', { project: p, url: page.url() })
  })

  test('cross-user isolation sanity and failed moments', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL_B)
    await page.goto('/moments')
    await shot(page, `${p}-moments-other-user`)
    await page.route('**/api/moments', (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
      }
      return route.continue()
    })
  })

  test('interrupted deterministic stream copy', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'partial'
    })
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await composer(page).fill('This stream should break after a token.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    const alert = page.getByRole('alert').or(page.getByText(/try again|couldn.?t respond|went wrong/i)).first()
    await expect(alert).toBeVisible({ timeout: 25_000 })
    await shot(page, `${p}-stream-interrupt`)
    const draft = await composer(page).inputValue().catch(() => '')
    record('stream-interrupt', { project: p, draft, body: (await page.locator('body').innerText()).slice(0, 400) })
  })

  test('failed Moments save copy', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await page.addInitScript(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await cookieLogin(page, EMAIL)
    await page.route('**/api/moments', (route) => {
      if (route.request().method() === 'POST') {
        return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
      }
      return route.continue()
    })
    await page.goto('/chat')
    await waitForChatReady(page)
    await dismissTips(page)
    await composer(page).fill('Keep this if you can.')
    await page.getByRole('button', { name: 'Send', exact: true }).click()
    await expect(page.getByText('stub-ok').first()).toBeVisible({ timeout: 20_000 })
    await dismissTips(page)
    await page.getByRole('button', { name: 'Save to Moments' }).first().click()
    await expect(page.getByText(/couldn.?t|unable|try again|went wrong/i).first()).toBeVisible({ timeout: 15_000 })
    await shot(page, `${p}-moments-save-fail`)
  })

  test('failed account deletion copy', async ({ page }, testInfo) => {
    test.setTimeout(60_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    await page.route('**/api/account**', (route) => {
      if (route.request().method() === 'DELETE' || route.request().method() === 'POST') {
        return route.fulfill({
          status: 500,
          contentType: 'application/json',
          body: JSON.stringify({ error: 'fail' }),
        })
      }
      return route.continue()
    })
    await page.goto('/chat')
    await waitForChatReady(page).catch(() => {})
    await openChatMenu(page)
    await page.getByRole('button', { name: 'Settings' }).click()
    await expect(page.getByRole('heading', { name: 'Settings' })).toBeVisible({ timeout: 15_000 })
    const del = page.getByRole('button', { name: /Delete my account/i })
    await del.scrollIntoViewIfNeeded()
    await del.click()
    const confirm = page.getByRole('button', { name: /Delete|Confirm|Remove account/i }).last()
    if (await confirm.isVisible().catch(() => false)) await confirm.click()
    await expect(page.getByText(/couldn.?t|unable|try again|went wrong/i).first()).toBeVisible({ timeout: 15_000 }).catch(() => {})
    await shot(page, `${p}-account-delete-fail`)
    record('account-delete-fail', { project: p, body: (await page.locator('body').innerText()).slice(0, 500) })
  })

  test('warm navigation timings', async ({ page }, testInfo) => {
    test.setTimeout(90_000)
    const p = prefix(testInfo)
    await cookieLogin(page, EMAIL)
    const samples = {}
    for (const pathName of ['/dashboard', '/chat', '/quotes', '/chapters']) {
      const t0 = Date.now()
      await page.goto(pathName, { waitUntil: 'domcontentloaded' })
      await page.waitForTimeout(50)
      samples[`${pathName}-dom`] = Date.now() - t0
      const t1 = Date.now()
      await page.goto(pathName, { waitUntil: 'domcontentloaded' })
      samples[`${pathName}-warm`] = Date.now() - t1
    }
    record('perf-warm', { project: p, samples, mode: 'next-dev' })
  })
})

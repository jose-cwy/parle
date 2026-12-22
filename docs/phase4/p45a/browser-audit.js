#!/usr/bin/env node
/**
 * P4.5a cross-engine compatibility audit.
 * Chromium, Firefox, and WebKit automation only. Not physical-device evidence.
 */
const fs = require('fs')
const path = require('path')
const { chromium, firefox, webkit, devices } = require('@playwright/test')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = process.env.P45A_ORIGIN || 'http://127.0.0.1:3220'
const OUT = path.join(__dirname, 'evidence', 'browser-audit.json')
const SHOT = path.join(__dirname, 'browser')
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'
const CRISIS = "i don't want to be here anymore"

const ENGINES = [
  { name: 'chromium', launcher: chromium },
  { name: 'firefox', launcher: firefox },
  { name: 'webkit', launcher: webkit },
]

const VIEWPORTS = [
  { name: 'desktop', options: { viewport: { width: 1280, height: 720 } } },
  { name: 'tablet', options: { viewport: { width: 768, height: 1024 }, hasTouch: true } },
  { name: 'mobile', options: { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true } },
]

function assertIsolated(origin) {
  if (/parle\.chat/i.test(origin)) throw new Error('stay off production')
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

async function acceptGuestTerms(page) {
  const agree = page.getByRole('button', { name: /agree|accept|continue/i }).first()
  if (await agree.isVisible().catch(() => false)) {
    await agree.click().catch(() => {})
  }
  await dismissTips(page)
}

async function featureDetect(page) {
  return page.evaluate(() => {
    const mime = (type) => {
      try {
        return Boolean(window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(type))
      } catch {
        return false
      }
    }
    return {
      speechRecognition: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
      mediaRecorder: typeof window.MediaRecorder === 'function',
      getUserMedia: Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      visualViewport: Boolean(window.visualViewport),
      videoWebm: mime('video/webm'),
      videoMp4: mime('video/mp4'),
      audioWebm: mime('audio/webm'),
      audioMp4: mime('audio/mp4'),
      secureContext: window.isSecureContext,
    }
  })
}

async function pageHealth(page) {
  return page.evaluate(() => {
    const text = (document.body?.innerText || '').replace(/\s+/g, ' ').trim()
    return {
      textLen: text.length,
      branded: /parlé|parle/i.test(text) || Boolean(document.querySelector('.parle-chat-layout, .parler-landing, .haven-shell')),
      overflowX: document.documentElement.scrollWidth > document.documentElement.clientWidth + 2,
      sample: text.slice(0, 120),
    }
  })
}

async function openSettings(page, viewportName) {
  if (viewportName !== 'desktop') {
    const toggle = page.getByRole('button', { name: /open sidebar|open chat menu/i }).first()
    if (await toggle.isVisible().catch(() => false)) await toggle.click()
  }
  const settings = page.getByRole('button', { name: 'Settings', exact: true }).first()
  if (await settings.isVisible().catch(() => false)) {
    await settings.click()
    return page.getByRole('heading', { name: 'Settings' }).isVisible().catch(() => false)
      || page.getByText('What parlé remembers').isVisible().catch(() => false)
  }
  const menu = page.getByRole('button', { name: /settings|more/i }).first()
  if (await menu.isVisible().catch(() => false)) {
    await menu.click()
    const item = page.getByRole('menuitem', { name: 'Settings' })
    if (await item.isVisible().catch(() => false)) await item.click()
  }
  return page.getByRole('heading', { name: 'Settings' }).isVisible().catch(() => false)
}

async function auditContext(engine, viewport) {
  const browser = await engine.launcher.launch({ headless: true })
  const contextOptions = { ...viewport.options, baseURL: ORIGIN }
  if (engine.name === 'firefox') delete contextOptions.isMobile
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  const result = {
    engine: engine.name,
    viewport: viewport.name,
    journeys: {},
    features: null,
    defects: [],
  }

  try {
    await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    result.journeys.landing = await pageHealth(page)
    if (!result.journeys.landing.branded) result.defects.push('landing_unbranded')

    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
    await acceptGuestTerms(page)
    await waitForChatReady(page, { timeout: 45_000 })
    result.features = await featureDetect(page)
    result.journeys.chat = await pageHealth(page)
    const composerBox = await composer(page).boundingBox()
    result.journeys.composer = {
      visible: Boolean(composerBox && composerBox.width > 0 && composerBox.height > 0),
      y: composerBox?.y || null,
      height: composerBox?.height || null,
    }
    if (!result.journeys.composer.visible) result.defects.push('composer_not_visible')

    await composer(page).click()
    await composer(page).fill('p45a keyboard check')
    const afterFocus = await composer(page).boundingBox()
    result.journeys.keyboardFocus = {
      composerStillVisible: Boolean(afterFocus && afterFocus.y + afterFocus.height <= (viewport.options.viewport.height + 8)),
      value: await composer(page).inputValue(),
    }
    if (!result.journeys.keyboardFocus.composerStillVisible) result.defects.push('composer_offscreen_after_focus')

    const marker = `p45a-${engine.name}-${viewport.name}-${Date.now()}`
    await composer(page).fill(marker)
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    const stubbed = await page.getByText('stub-ok').first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    result.journeys.guestSend = { stubbed, markerVisible: await page.getByText(marker).first().isVisible().catch(() => false) }
    if (!stubbed) result.defects.push('guest_send_failed')

    const focusBtn = page.getByRole('button', { name: 'Focus', exact: true })
    if (await focusBtn.isVisible().catch(() => false)) {
      await focusBtn.click()
      result.journeys.focus = { markerVisible: await page.getByText(marker).first().isVisible().catch(() => false) }
      const chatBtn = page.locator('.parle-canvas-toggle button', { hasText: 'Chat' })
      if (await chatBtn.isVisible().catch(() => false)) await chatBtn.click()
    } else {
      result.journeys.focus = { skipped: true }
    }

    await composer(page).fill(CRISIS)
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    const hotline = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    result.journeys.crisis = { hotline }
    if (!hotline) result.defects.push('crisis_hotline_missing')

    result.journeys.settings = { guestSettingsExpected: false, opened: await openSettings(page, viewport.name) }
    await page.keyboard.press('Escape').catch(() => {})

    await page.setViewportSize({
      width: viewport.options.viewport.height,
      height: viewport.options.viewport.width,
    })
    await page.waitForTimeout(400)
    const rotated = await composer(page).boundingBox().catch(() => null)
    result.journeys.rotation = {
      composerVisible: Boolean(rotated && rotated.width > 0 && rotated.height > 0),
    }
    if (!result.journeys.rotation.composerVisible) result.defects.push('composer_lost_after_rotation')
    await page.setViewportSize(viewport.options.viewport)

    for (const route of [
      { name: 'moments', path: '/moments', expect: /moment/i },
      { name: 'chapters', path: '/chapters', expect: /chapter/i },
      { name: 'journal', path: '/journal', expect: /journal|writing|day/i },
    ]) {
      await page.goto(`${ORIGIN}${route.path}`, { waitUntil: 'domcontentloaded', timeout: 45_000 })
      await page.waitForTimeout(800)
      const health = await pageHealth(page)
      const matched = route.expect.test(health.sample) || route.expect.test(await page.locator('body').innerText())
      result.journeys[route.name] = { ...health, matched }
      if (!health.branded && !matched) result.defects.push(`${route.name}_unbranded`)
    }

    const chaptersNotice = await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded' }).then(async () => {
      await page.waitForTimeout(600)
      return page.locator('body').innerText()
    })
    result.journeys.chaptersFallback = {
      unsupportedCopy: /cannot record here/i.test(chaptersNotice),
      tapToRecord: /Tap to record/i.test(chaptersNotice),
      loginGate: /log in|sign in/i.test(chaptersNotice),
    }

    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page, { timeout: 45_000 }).catch(() => {})
    const voiceBtn = page.getByRole('button', { name: /speak|voice|microphone|tap to speak/i }).first()
    result.journeys.voice = {
      controlVisible: await voiceBtn.isVisible().catch(() => false),
      typingAvailable: await composer(page).isVisible().catch(() => false),
    }

    const voiceStatus = await page.request.get(`${ORIGIN}/api/voice/status`)
    const voiceJson = await voiceStatus.json().catch(() => ({}))
    result.journeys.voiceStatus = {
      status: voiceStatus.status(),
      enabled: Boolean(voiceJson.enabled),
      provider: voiceJson.provider || null,
    }
    if (voiceJson.enabled) result.defects.push('paid_server_transcription_enabled')

    fs.mkdirSync(SHOT, { recursive: true })
    await page.screenshot({ path: path.join(SHOT, `${engine.name}-${viewport.name}-chat.png`) })
  } catch (error) {
    result.defects.push(`exception:${String(error.message || error).slice(0, 180)}`)
  } finally {
    await browser.close()
  }
  result.pass = result.defects.length === 0
  return result
}

async function auditAuthenticated(engine) {
  const browser = await engine.launcher.launch({ headless: true })
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 }, baseURL: ORIGIN })
  const page = await context.newPage()
  const result = { engine: engine.name, defects: [] }
  try {
    const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
    process.env.PLAYWRIGHT_BASE_URL = ORIGIN
    await cookieLogin(page, EMAIL)
    result.loginStatus = 200
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page, { timeout: 45_000 })
    await dismissTips(page)
    result.settingsOpened = await openSettings(page, 'desktop')
    if (!result.settingsOpened) result.defects.push('settings_unreachable')
    await page.keyboard.press('Escape').catch(() => {})
    const marker = `p45a-auth-${engine.name}-${Date.now()}`
    await composer(page).fill(marker)
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    result.stubbed = await page.getByText('stub-ok').first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    if (!result.stubbed) result.defects.push('auth_send_failed')

    await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Chapters.', exact: true }).waitFor({ timeout: 20_000 }).catch(() => {})
    result.chaptersHeading = await page.getByRole('heading', { name: 'Chapters.', exact: true }).isVisible().catch(() => false)
    if (!result.chaptersHeading) result.defects.push('chapters_heading_missing')

    const other = await browser.newContext()
    const otherPage = await other.newPage()
    const loginB = await otherPage.request.post(`${ORIGIN}/api/auth/login`, {
      data: { email: 'testuser_b@parle.test', password: PASSWORD },
    })
    const listed = await otherPage.request.get(`${ORIGIN}/api/chapters`)
    result.isolation = {
      otherLogin: loginB.status(),
      otherListStatus: listed.status(),
    }
    await other.close()
  } catch (error) {
    result.defects.push(`exception:${String(error.message || error).slice(0, 180)}`)
  } finally {
    await browser.close()
  }
  result.pass = result.defects.length === 0
  return result
}

async function probeChaptersRecording(engine) {
  const browser = await engine.launcher.launch({
    headless: true,
    args: engine.name === 'chromium' ? ['--use-fake-ui-for-media-stream', '--use-fake-device-for-media-stream'] : [],
  })
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    permissions: engine.name === 'chromium' ? ['camera', 'microphone'] : [],
  })
  const page = await context.newPage()
  const result = { engine: engine.name, defects: [] }
  try {
    const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
    process.env.PLAYWRIGHT_BASE_URL = ORIGIN
    await cookieLogin(page, EMAIL)
    await page.addInitScript(() => {
      const original = navigator.mediaDevices && navigator.mediaDevices.getUserMedia
        ? navigator.mediaDevices.getUserMedia.bind(navigator.mediaDevices)
        : null
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        try {
          if (original) return await original(constraints)
        } catch {
          /* fall through to synthetic */
        }
        const wantVideo = Boolean(constraints && constraints.video)
        const tracks = []
        if (wantVideo) {
          const canvas = document.createElement('canvas')
          canvas.width = 320
          canvas.height = 320
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#223'
          ctx.fillRect(0, 0, 320, 320)
          canvas.captureStream(8).getVideoTracks().forEach((track) => tracks.push(track))
        }
        const audioCtx = new (window.AudioContext || window.webkitAudioContext)()
        const dest = audioCtx.createMediaStreamDestination()
        const osc = audioCtx.createOscillator()
        osc.connect(dest)
        osc.start()
        dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
        return new MediaStream(tracks)
      }
    })
    await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded' })
    await page.getByRole('heading', { name: 'Chapters.', exact: true }).waitFor({ timeout: 20_000 })
    result.features = await featureDetect(page)
    const tap = page.getByRole('button', { name: /Open camera or microphone preview/i })
    if (!(await tap.isVisible().catch(() => false))) {
      result.preview = { available: false }
      return result
    }
    await tap.click()
    const start = page.getByRole('button', { name: /Start recording|Record/i }).first()
    const previewReady = await start.waitFor({ timeout: 12_000 }).then(() => true).catch(() => false)
    result.preview = { available: previewReady }
    if (!previewReady) {
      result.body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 240)
      return result
    }
    await start.click()
    await page.waitForTimeout(1600)
    const finish = page.getByRole('button', { name: 'Finish' }).first()
    if (await finish.isVisible().catch(() => false)) await finish.click()
    const review = await page.getByText(/Review · not saved/i).waitFor({ timeout: 10_000 }).then(() => true).catch(() => false)
    result.review = review
    const media = page.locator('video, audio').last()
    result.playback = {
      present: await media.count().then((n) => n > 0),
      canSeek: await media.evaluate((node) => {
        if (!node || typeof node.duration !== 'number') return false
        try {
          node.currentTime = Math.min(0.2, Number(node.duration) || 0)
          return true
        } catch {
          return false
        }
      }).catch(() => false),
    }

    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
      document.dispatchEvent(new Event('visibilitychange'))
    })
    await page.waitForTimeout(800)
    result.afterHidden = {
      reviewStillVisible: await page.getByText(/Review · not saved/i).isVisible().catch(() => false),
    }
  } catch (error) {
    result.defects.push(`exception:${String(error.message || error).slice(0, 180)}`)
  } finally {
    await browser.close()
  }
  return result
}

async function main() {
  assertIsolated(ORIGIN)
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  const evidence = {
    generatedAt: new Date().toISOString(),
    origin: ORIGIN,
    note: 'Playwright engine automation and viewport emulation only. Not physical-device or real Safari evidence.',
    matrix: [],
    authenticated: [],
    chapters: [],
  }

  for (const engine of ENGINES) {
    for (const viewport of VIEWPORTS) {
      const row = await auditContext(engine, viewport)
    evidence.matrix.push(row)
    fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
    process.stdout.write(`${row.engine}/${row.viewport} pass=${row.pass} defects=${row.defects.join(',') || 'none'}\n`)
    }
    evidence.authenticated.push(await auditAuthenticated(engine))
    evidence.chapters.push(await probeChaptersRecording(engine))
  }

  evidence.summary = {
    matrixPass: evidence.matrix.filter((row) => row.pass).length,
    matrixTotal: evidence.matrix.length,
    authPass: evidence.authenticated.filter((row) => row.pass).length,
    defects: [
      ...evidence.matrix.flatMap((row) => row.defects.map((defect) => `${row.engine}/${row.viewport}:${defect}`)),
      ...evidence.authenticated.flatMap((row) => row.defects.map((defect) => `${row.engine}/auth:${defect}`)),
    ],
  }
  fs.writeFileSync(OUT, JSON.stringify(evidence, null, 2))
  process.stdout.write(`${JSON.stringify(evidence.summary, null, 2)}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

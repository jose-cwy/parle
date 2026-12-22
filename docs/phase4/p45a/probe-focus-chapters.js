#!/usr/bin/env node
const { chromium, firefox, webkit } = require('@playwright/test')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')

const ORIGIN = 'http://127.0.0.1:3220'
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'

async function probeFocus(engine, launcher) {
  const browser = await launcher.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const result = { engine }
  try {
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    const gotIt = page.getByRole('button', { name: /^got it$/i })
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
    const marker = `focus-${engine}`
    await composer(page).fill(marker)
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    await page.getByText('stub-ok').first().waitFor({ timeout: 20_000 })
    await page.locator('.parle-canvas-toggle button', { hasText: 'Focus' }).click()
    result.focusPressed = await page.locator('.parle-canvas-toggle button', { hasText: 'Focus' }).getAttribute('aria-pressed')
    await page.locator('.parle-canvas-toggle button', { hasText: 'Chat' }).click({ timeout: 8_000 })
    result.chatPressed = await page.locator('.parle-canvas-toggle button', { hasText: 'Chat' }).getAttribute('aria-pressed')
  } catch (error) {
    result.error = String(error.message || error).slice(0, 220)
  } finally {
    await browser.close()
  }
  return result
}

async function probeChapters(engine, launcher) {
  const browser = await launcher.launch({ headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  const result = { engine }
  try {
    process.env.PLAYWRIGHT_BASE_URL = ORIGIN
    await cookieLogin(page, EMAIL)
    result.login = 200
    await page.addInitScript(() => {
      navigator.mediaDevices.getUserMedia = async (constraints) => {
        const tracks = []
        if (constraints && constraints.video) {
          const canvas = document.createElement('canvas')
          canvas.width = 320
          canvas.height = 320
          const ctx = canvas.getContext('2d')
          ctx.fillStyle = '#334'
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
    await page.waitForTimeout(1500)
    result.url = page.url()
    result.body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 220)
    result.heading = await page.getByRole('heading', { name: 'Chapters.', exact: true }).isVisible().catch(() => false)
    result.features = await page.evaluate(() => ({
      mediaRecorder: typeof MediaRecorder === 'function',
      speech: Boolean(window.SpeechRecognition || window.webkitSpeechRecognition),
      getUserMedia: Boolean(navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
      videoWebm: Boolean(window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('video/webm')),
      videoMp4: Boolean(window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('video/mp4')),
      audioWebm: Boolean(window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/webm')),
      audioMp4: Boolean(window.MediaRecorder && MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported('audio/mp4')),
    }))
    const tap = page.getByRole('button', { name: /Open camera or microphone preview/i })
    result.tap = await tap.isVisible().catch(() => false)
    if (result.tap) {
      await tap.click()
      const start = page.getByRole('button', { name: 'Start recording' })
      result.preview = await start.waitFor({ timeout: 12_000 }).then(() => true).catch(() => false)
      if (result.preview) {
        await start.click()
        await page.waitForTimeout(1400)
        result.recording = await page.getByRole('button', { name: 'Finish' }).isVisible().catch(() => false)
        result.hideState = await page.evaluate(() => {
          try {
            Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' })
          } catch (error) {
            return { defineError: String(error.message || error) }
          }
          document.dispatchEvent(new Event('visibilitychange'))
          window.dispatchEvent(new Event('pagehide'))
          return { visibilityState: document.visibilityState }
        })
        await page.waitForTimeout(1200)
        result.afterHide = {
          finishVisible: await page.getByRole('button', { name: 'Finish' }).isVisible().catch(() => false),
          review: await page.getByText(/Review · not saved/i).isVisible().catch(() => false),
          recordingVisible: await page.getByText(/Recording/i).first().isVisible().catch(() => false),
        }
      }
    }
  } catch (error) {
    result.error = String(error.message || error).slice(0, 240)
  } finally {
    await browser.close()
  }
  return result
}

async function main() {
  const engines = [
    ['chromium', chromium],
    ['firefox', firefox],
    ['webkit', webkit],
  ]
  const focus = []
  const chapters = []
  for (const [name, launcher] of engines) {
    focus.push(await probeFocus(name, launcher))
    chapters.push(await probeChapters(name, launcher))
    process.stdout.write(`${name} focus=${JSON.stringify(focus.at(-1))} chapters=${JSON.stringify(chapters.at(-1))}\n`)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

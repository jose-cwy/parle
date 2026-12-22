#!/usr/bin/env node
/**
 * Production-mode Chapters delayed-save leave journey.
 * Uses isolated next start. No paid provider calls.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { Client } = require('pg')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

const ORIGIN = process.env.P44_ORIGIN || 'http://127.0.0.1:3222'
const EMAIL = 'testuser_guest_empty@parle.test'
const PASSWORD = 'TestPassword123!'
const OUT = path.join(__dirname, 'evidence', 'chapters-delayed-save.json')

async function login(page) {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL])
  await client.end()
  const row = found.rows[0]
  if (!row) throw new Error('missing test user')
  const token = signToken({ id: row.id, email: row.email })
  await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
}

async function installSyntheticMedia(page) {
  await page.addInitScript(() => {
    navigator.mediaDevices.getUserMedia = async (constraints) => {
      const tracks = []
      if (constraints && constraints.video) {
        const canvas = document.createElement('canvas')
        canvas.width = 320
        canvas.height = 320
        const ctx = canvas.getContext('2d')
        ctx.fillStyle = '#2a2733'
        ctx.fillRect(0, 0, 320, 320)
        canvas.captureStream(10).getVideoTracks().forEach((track) => tracks.push(track))
      }
      const audioCtx = new AudioContext()
      const dest = audioCtx.createMediaStreamDestination()
      const osc = audioCtx.createOscillator()
      const gain = audioCtx.createGain()
      osc.frequency.value = 180
      gain.gain.value = 0.03
      osc.connect(gain)
      gain.connect(dest)
      osc.start()
      dest.stream.getAudioTracks().forEach((track) => tracks.push(track))
      return new MediaStream(tracks)
    }
  })
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    ...contextOptions,
    permissions: ['camera', 'microphone'],
  })
  const page = await context.newPage()
  await installSyntheticMedia(page)
  await login(page)
  await page.goto(`${ORIGIN}/chapters`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Chapters.' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
  await page.getByRole('button', { name: 'Start recording' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByText(/Recording ·/i).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(2200)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Finish')
    if (btn) btn.click()
  })
  await page.getByText(/Review · not saved/i).waitFor({ timeout: 10_000 })

  let releaseSave
  const held = new Promise((resolve) => {
    releaseSave = resolve
  })
  await page.route('**/api/chapters', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    await held
    await route.continue()
  })

  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Save')
    if (btn) btn.click()
  })
  await page.getByText(/Saving/i).waitFor({ timeout: 10_000 }).catch(() => null)

  let leaveMessage = ''
  page.once('dialog', async (dialog) => {
    leaveMessage = dialog.message()
    await dialog.dismiss()
  })
  await page.locator('a.parle-chapters__back').click()
  await page.waitForTimeout(500)
  const stayed = /chapters/.test(page.url())
  releaseSave()
  const saved = await page.getByText(/Saved · private/i).waitFor({ timeout: 25_000 }).then(() => true).catch(() => false)
  const overlay = await page.locator('nextjs-portal').count()
  await browser.close()
  return { project: name, leaveMessage, stayed, saved, overlay, url: page.url?.() }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await run('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await run('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, desktop, mobile }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  if (!desktop.stayed || !desktop.saved || !mobile.stayed || !mobile.saved) process.exit(1)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

#!/usr/bin/env node
/**
 * Focused P4.4b reliability journeys for requirements that were missing
 * or touched by the crisis-exemption change. Isolated origins only.
 */
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { chromium, devices } = require('@playwright/test')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

loadEnvLocal()

const PROD = process.env.P44B_PROD_ORIGIN || 'http://127.0.0.1:3222'
const STUB = process.env.P44B_STUB_ORIGIN || 'http://127.0.0.1:3220'
const EMAIL = 'testuser_guest_empty@parle.test'
const OUT = path.join(__dirname, 'evidence', 'reliability-gaps.json')

async function cookieLogin(page, origin) {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const found = await client.query('SELECT id, email FROM users WHERE lower(email) = lower($1)', [EMAIL])
  await client.end()
  const row = found.rows[0]
  const token = signToken({ id: row.id, email: row.email })
  await page.context().addCookies([{ name: 'hs_session', value: token, url: origin }])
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

async function sessionExpiryDraft(origin, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: origin })
  const page = await context.newPage()
  await cookieLogin(page, origin)
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  const draft = `Keep this unsent draft ${Date.now()}`
  await composer(page).fill(draft)
  await page.context().clearCookies()
  await page.reload({ waitUntil: 'domcontentloaded' })
  const sessionEnded = await page.getByTestId('session-ended').waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
  const guestMixed = await page.getByText(/Guest mode/i).count()
  const body = await page.locator('body').innerText()
  const composerValue = await page.locator('textarea').first().inputValue().catch(() => '')
  await browser.close()
  return {
    sessionEnded,
    guestMixed,
    draftKept: composerValue.includes(draft) || body.includes(draft),
    composerValue,
  }
}

async function interruptedRetry(contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: STUB })
  const page = await context.newPage()
  await page.goto(`${STUB}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await page.evaluate(() => {
    window.__PARLE_V2_STUB = 'partial'
  })
  const marker = `Interrupt retry ${Date.now()}`
  await composer(page).fill(marker)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const retry = page.getByRole('button', { name: 'Retry' })
  const retryVisible = await retry.waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
  if (retryVisible) {
    await page.evaluate(() => {
      window.__PARLE_V2_STUB = 'ok'
    })
    await retry.click()
    await page.getByText(/stub-ok/i).first().waitFor({ timeout: 15_000 }).catch(() => null)
  }
  const body = await page.locator('body').innerText()
  await browser.close()
  return {
    retryVisible,
    userCount: (body.match(new RegExp(marker, 'g')) || []).length,
    recovered: /stub-ok/i.test(body),
    kept: body.includes(marker),
  }
}

async function newChatDuringGeneration(contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: PROD })
  const page = await context.newPage()
  await cookieLogin(page, PROD)
  await page.goto(`${PROD}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  const ids = await page.evaluate(async () => {
    const res = await fetch('/api/conversations', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ modeId: 'cross' }),
    })
    const data = await res.json()
    return data.conversation.id
  })
  await page.route(`**/api/conversations/${ids}/messages`, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 2500))
    await route.fulfill({
      status: 200,
      contentType: 'application/json',
      body: JSON.stringify({ reply: 'late-reply-must-not-leak', conversationId: ids }),
    })
  })
  await page.goto(`${PROD}/chat?c=${ids}`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await composer(page).fill('Message before new chat')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const openSidebar = page.getByRole('button', { name: /Open sidebar/i }).first()
  if (await openSidebar.isVisible().catch(() => false)) await openSidebar.click()
  await page.getByRole('button', { name: /New chat/i }).first().click()
  await page.waitForTimeout(2800)
  const body = await page.locator('body').innerText()
  const url = page.url()
  await browser.close()
  return {
    leaked: body.includes('late-reply-must-not-leak'),
    url,
  }
}

async function longStream(contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: STUB })
  const page = await context.newPage()
  await page.goto(`${STUB}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await page.evaluate(() => {
    window.__PARLE_V2_STUB = 'drip'
  })
  const marker = `Long stream ${'word '.repeat(40)}${Date.now()}`
  await composer(page).fill(marker.slice(0, 400))
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText(/stub-ok/i).first().waitFor({ timeout: 15_000 }).catch(() => null)
  const body = await page.locator('body').innerText()
  const sendEnabled = !(await composer(page).isDisabled().catch(() => true))
  await browser.close()
  return {
    userKept: body.includes('Long stream'),
    composerResponsive: sendEnabled || body.includes('Generating'),
    crashed: /Application error|Unhandled/i.test(body),
  }
}

async function chaptersFailures(origin, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({
    ...contextOptions,
    baseURL: origin,
    permissions: ['camera', 'microphone'],
  })
  const page = await context.newPage()
  await installSyntheticMedia(page)
  await cookieLogin(page, origin)
  await page.goto(`${origin}/chapters`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Chapters.' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: /Open camera or microphone preview/i }).click()
  await page.getByRole('button', { name: 'Start recording' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: 'Start recording' }).click()
  await page.getByText(/Recording ·/i).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(1800)
  await page.evaluate(() => {
    const btn = [...document.querySelectorAll('button')].find((node) => node.textContent.trim() === 'Finish')
    if (btn) btn.click()
  })
  await page.getByText(/Review · not saved/i).waitFor({ timeout: 10_000 })

  let savePosts = 0
  await page.route('**/api/chapters', async (route) => {
    if (route.request().method() !== 'POST') {
      await route.continue()
      return
    }
    savePosts += 1
    if (savePosts === 1) {
      await new Promise((resolve) => setTimeout(resolve, 800))
      await route.fulfill({
        status: 500,
        contentType: 'application/json',
        body: JSON.stringify({ error: 'Could not save this chapter. It is still on this device.' }),
      })
      return
    }
    await route.continue()
  })
  await page.getByRole('button', { name: 'Save' }).click()
  await page.getByRole('button', { name: 'Save' }).click({ force: true }).catch(() => null)
  await page.getByText(/still on this device/i).waitFor({ timeout: 15_000 })
  const reviewKept = await page.getByText(/Review · not saved|still on this device/i).first().isVisible()
  const savedFalsely = await page.getByText(/Saved · private/i).count()
  await page.getByRole('button', { name: /Try saving again/i }).click()
  const saved = await page.getByText(/Saved · private/i).waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)

  await page.route('**/api/chapters/*/media**', (route) =>
    route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) }),
  )
  const media = page.locator('audio.parle-chapters__player, video.parle-chapters__review-video').first()
  if (await media.count()) {
    await media.evaluate((node) => {
      node.dispatchEvent(new Event('error'))
    })
  }
  const playbackError = await page.getByText(/could not be played|no longer available/i).first().waitFor({ timeout: 5_000 }).then(() => true).catch(() => false)

  await page.route('**/api/chapters/**', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
    }
    return route.continue()
  })
  if (!(await page.getByRole('button', { name: /^Delete$/i }).first().isVisible().catch(() => false))) {
    await page.getByRole('button', { name: /Sun, 20 Dec|chapter/i }).first().click()
  }
  const remove = page.getByRole('button', { name: /^Delete$/i }).first()
  await remove.waitFor({ state: 'visible', timeout: 10_000 })
  await remove.click()
  await page.getByRole('button', { name: /Delete chapter/i }).click()
  const deleteError = await page.getByText(/could not be fully removed/i).waitFor({ timeout: 8_000 }).then(() => true).catch(() => false)
  const stillListed = await page.getByText(/Saved · private/i).first().isVisible().catch(() => false)

  await browser.close()
  return {
    savePosts,
    reviewKept,
    savedFalsely,
    savedAfterRetry: saved,
    playbackError,
    deleteError,
    stillListed,
  }
}

async function momentsFailures(origin, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ...contextOptions, baseURL: origin })
  const page = await context.newPage()
  await cookieLogin(page, origin)
  const created = await page.request.post(`${origin}/api/moments`, {
    headers: { Origin: origin },
    data: { text: `P44b moment ${Date.now()}`, source: 'response' },
  })
  const createdBody = await created.json().catch(() => ({}))
  const momentId = createdBody.moment?.id || createdBody.id
  await page.route('**/api/moments/**', (route) => {
    if (route.request().method() === 'DELETE') {
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
    }
    return route.continue()
  })
  await page.goto(`${origin}/moments`, { waitUntil: 'domcontentloaded' })
  await page.getByRole('heading', { name: 'Moments' }).waitFor({ timeout: 20_000 })
  const marker = createdBody.moment?.text || createdBody.text || 'P44b moment'
  const visibleBefore = await page.getByText(/P44b moment/i).first().waitFor({ timeout: 15_000 }).then(() => true).catch(() => false)
  const remove = page.getByRole('button', { name: 'Remove Moment' }).first()
  if (await remove.isVisible().catch(() => false)) await remove.click()
  const confirm = page.getByRole('button', { name: /^Remove$/i }).last()
  if (await confirm.isVisible().catch(() => false)) await confirm.click().catch(() => null)
  const errorVisible = await page.getByText(/Could not remove this Moment/i).waitFor({ timeout: 8_000 }).then(() => true).catch(() => false)
  const stillThere = await page.getByText(/P44b moment/i).first().isVisible().catch(() => false)
  if (momentId) {
    await page.unroute('**/api/moments/**')
    await page.request.delete(`${origin}/api/moments/${momentId}`, { headers: { Origin: origin } }).catch(() => null)
  }
  await browser.close()
  return { created: created.ok(), visibleBefore, errorVisible, stillThere, marker }
}

async function safe(label, fn) {
  try {
    return await fn()
  } catch (error) {
    return { failed: true, label, error: String(error.message || error).slice(0, 400) }
  }
}

async function runProject(name, contextOptions) {
  return {
    project: name,
    sessionExpiry: await safe('sessionExpiry', () => sessionExpiryDraft(PROD, contextOptions)),
    interruptedRetry: await safe('interruptedRetry', () => interruptedRetry(contextOptions)),
    newChatDuringGeneration: await safe('newChatDuringGeneration', () => newChatDuringGeneration(contextOptions)),
    longStream: await safe('longStream', () => longStream(contextOptions)),
    chapters: await safe('chapters', () => chaptersFailures(PROD, contextOptions)),
    moments: await safe('moments', () => momentsFailures(PROD, contextOptions)),
  }
}

async function main() {
  if (/parle\.chat/i.test(PROD) || /parle\.chat/i.test(STUB)) throw new Error('stay off production')
  const desktop = await runProject('desktop', { viewport: { width: 1280, height: 720 } })
  const mobile = await runProject('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), prod: PROD, stub: STUB, desktop, mobile }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

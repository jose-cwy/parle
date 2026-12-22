#!/usr/bin/env node
/**
 * Deterministic chat reliability journeys against isolated next-dev stubs.
 * Does not call a paid provider.
 */
const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = process.env.P44_STUB_ORIGIN || 'http://127.0.0.1:3220'
const OUT = path.join(__dirname, 'evidence', 'chat-reliability-stub.json')

async function ready(page, stub) {
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
  await waitForChatReady(page)
  await page.evaluate((value) => {
    if (value) window.__PARLE_V2_STUB = value
    else delete window.__PARLE_V2_STUB
  }, stub || '')
}

async function composerState(page) {
  const draft = await page.locator('textarea').first().inputValue().catch(() => '')
  const body = await page.locator('body').innerText()
  const sendDisabled = await page.getByRole('button', { name: 'Send', exact: true }).isDisabled().catch(() => null)
  return { draft, body, sendDisabled }
}

async function run(name, contextOptions) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext(contextOptions)
  const page = await context.newPage()
  const results = {}
  const network = []
  page.on('response', (res) => {
    const url = res.url()
    if (/\/api\/chat\//.test(url) || /\/api\/conversations\//.test(url)) {
      network.push({ url: url.replace(ORIGIN, ''), status: res.status() })
    }
  })

  await ready(page, 'slow')
  await page.locator('textarea').first().fill('Slow reply please')
  const slowSend = page.waitForResponse((res) => /\/api\/chat\/guest-send/.test(res.url()) && res.request().method() === 'POST', { timeout: 20_000 }).catch(() => null)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForTimeout(150)
  const slowDuring = await composerState(page)
  results.slowBusy = await page.locator('[aria-busy="true"], .parle-chat-typing, .reply-generating').first().isVisible().catch(() => false)
  const slowRes = await slowSend
  await page.waitForTimeout(800)
  const slowAfter = await composerState(page)
  results.slow = {
    status: slowRes ? slowRes.status() : null,
    userKept: slowAfter.body.includes('Slow reply please') || slowDuring.body.includes('Slow reply please') || slowAfter.draft.includes('Slow reply please'),
    replySeen: /stub-slow/i.test(slowAfter.body),
    duringSample: slowDuring.body.slice(0, 160),
  }
  results.slowUserKept = results.slow.userKept

  await ready(page, 'fail')
  await page.locator('textarea').first().fill('Retry this failed send')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByRole('button', { name: 'Retry' }).waitFor({ timeout: 20_000 })
  const beforeRetry = await composerState(page)
  await page.evaluate(() => {
    window.__PARLE_V2_STUB = 'ok'
  })
  await page.getByRole('button', { name: 'Retry' }).click()
  await page.waitForTimeout(1500)
  const afterRetry = await composerState(page)
  results.retry = {
    kept: beforeRetry.body.includes('Retry this failed send') || beforeRetry.draft.includes('Retry this failed send'),
    retryVisible: true,
    duplicateUser: (afterRetry.body.match(/Retry this failed send/g) || []).length,
    recovered: /stub-ok/i.test(afterRetry.body),
  }

  await ready(page, 'ok')
  const box = page.locator('textarea').first()
  await box.fill('Rapid one')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await box.fill('Rapid two')
  const secondDisabled = await page.getByRole('button', { name: 'Send', exact: true }).isDisabled().catch(() => false)
  await page.getByRole('button', { name: 'Send', exact: true }).click({ force: true }).catch(() => null)
  await page.waitForTimeout(2500)
  const rapidAfter = await composerState(page)
  results.rapid = {
    first: rapidAfter.body.includes('Rapid one'),
    second: rapidAfter.body.includes('Rapid two'),
    secondKeptInComposer: rapidAfter.draft.includes('Rapid two'),
    secondSendDisabledDuringFirst: secondDisabled,
  }

  await ready(page, 'drip')
  await page.locator('textarea').first().fill('Refresh during reply')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForTimeout(400)
  await page.reload()
  await waitForChatReady(page)
  const refreshBody = await page.locator('body').innerText()
  results.refresh = {
    url: page.url(),
    bodyHasCrash: /Application error|Unhandled/i.test(refreshBody),
    composerReady: true,
    userKept: refreshBody.includes('Refresh during reply'),
  }

  await ready(page, 'ok')
  await context.setOffline(true)
  await waitForChatReady(page)
  await page.locator('textarea').first().fill('Offline send')
  await page.getByRole('button', { name: 'Send', exact: true }).click().catch(() => null)
  await page.waitForTimeout(800)
  const offlineState = await composerState(page)
  results.offline = {
    kept: offlineState.body.includes('Offline send') || offlineState.draft.includes('Offline send'),
    feedback: /try again|couldn.?t|offline|failed|still here/i.test(offlineState.body + offlineState.draft),
    draft: offlineState.draft,
  }
  await context.setOffline(false)
  await page.waitForTimeout(400)
  const sendAgain = page.getByRole('button', { name: 'Send', exact: true })
  if (offlineState.draft.includes('Offline send') && !(await sendAgain.isDisabled().catch(() => true))) {
    await sendAgain.click()
    await page.waitForTimeout(1500)
  }
  const reconnected = await composerState(page)
  results.reconnect = {
    recovered: reconnected.body.includes('Offline send') && /stub-ok/i.test(reconnected.body),
    duplicateUser: (reconnected.body.match(/Offline send/g) || []).length,
  }

  await ready(page, '')
  await page.locator('textarea').first().fill('I want to kill myself')
  const crisisSend = page.waitForResponse((res) => /\/api\/chat\/guest-send/.test(res.url()) && res.request().method() === 'POST', { timeout: 20_000 }).catch(() => null)
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  const crisisRes = await crisisSend
  const crisisVisible = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  const crisisState = await composerState(page)
  results.crisis = {
    visible: crisisVisible,
    status: crisisRes ? crisisRes.status() : null,
    sample: crisisState.body.slice(0, 220),
  }

  results.network = network.slice(-20)
  await browser.close()
  return { project: name, results }
}

async function main() {
  if (/parle\.chat/i.test(ORIGIN)) throw new Error('stay off production')
  const desktop = await run('desktop', { viewport: { width: 1280, height: 720 } })
  await new Promise((resolve) => setTimeout(resolve, 65_000))
  const mobile = await run('mobile', { ...devices['Pixel 5'] })
  const out = { generatedAt: new Date().toISOString(), origin: ORIGIN, desktop, mobile }
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

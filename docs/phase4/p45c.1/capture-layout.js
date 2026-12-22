const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = process.env.P45C1_ORIGIN || 'http://127.0.0.1:3240'
const PHASE = process.env.P45C1_PHASE || 'before'
const OUT = path.join(__dirname, PHASE)
const EMAIL = 'testuser_a@parle.test'

const VIEWPORTS = [
  { name: '320', width: 320, height: 693, isMobile: true },
  { name: '375', width: 375, height: 812, isMobile: true },
  { name: '390', width: 390, height: 844, isMobile: true },
  { name: '430', width: 430, height: 932, isMobile: true },
  { name: 'tablet', width: 768, height: 1024, isMobile: false },
  { name: 'desktop', width: 1280, height: 800, isMobile: false },
]

async function login(page, origin) {
  await cookieLogin(page, EMAIL)
  const token = (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value
  await page.context().addCookies([{ name: 'hs_session', value: token, url: origin }])
}

async function dismissNotices(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const skip = page.getByRole('button', { name: /skip onboarding|skip for now/i })
  if (await skip.isVisible().catch(() => false)) await skip.click()
}

async function startNewChat(page) {
  const greeting = page.getByText(/How are you doing/i).first()
  if (await greeting.isVisible().catch(() => false)) return
  const openSidebar = page.getByRole('button', { name: 'Open sidebar' }).first()
  if (await openSidebar.isVisible().catch(() => false)) {
    await openSidebar.click()
    await page.waitForTimeout(250)
  }
  const newChat = page.getByRole('button', { name: /new chat/i }).first()
  await newChat.click()
  await greeting.waitFor({ timeout: 20_000 })
  await dismissNotices(page)
}

function box(el) {
  if (!el) return null
  const r = el.getBoundingClientRect()
  const cs = getComputedStyle(el)
  return {
    top: Math.round(r.top * 10) / 10,
    left: Math.round(r.left * 10) / 10,
    right: Math.round(r.right * 10) / 10,
    bottom: Math.round(r.bottom * 10) / 10,
    width: Math.round(r.width * 10) / 10,
    height: Math.round(r.height * 10) / 10,
    display: cs.display,
    justify: cs.justifyContent,
    align: cs.alignItems,
    padding: cs.padding,
    overflow: cs.overflow,
    position: cs.position,
  }
}

async function measure(page) {
  return page.evaluate(() => {
    const doc = document.documentElement
    const q = (sel) => document.querySelector(sel)
    const box = (el) => {
      if (!el) return null
      const r = el.getBoundingClientRect()
      const cs = getComputedStyle(el)
      return {
        top: Math.round(r.top * 10) / 10,
        left: Math.round(r.left * 10) / 10,
        right: Math.round(r.right * 10) / 10,
        bottom: Math.round(r.bottom * 10) / 10,
        width: Math.round(r.width * 10) / 10,
        height: Math.round(r.height * 10) / 10,
        display: cs.display,
        justify: cs.justifyContent,
        align: cs.alignItems,
        padding: cs.padding,
        overflow: cs.overflow,
        position: cs.position,
      }
    }
    const header = q('.parle-canvas-header')
    const title = q('.parle-canvas-header__title')
    const toggle = q('.parle-canvas-toggle')
    const empty = q('.parle-chat-empty-state')
    const greeting = q('.parle-voice-heading, .parle-chat-empty-state__greeting')
    const symbol = q('.parle-living-symbol, .parle-voice-home__wave-wrap')
    const composer = q('.parle-voice-composer__card, .parle-chat-main__bottom-input')
    const nav = q('.haven-shell__mobile-bottom-nav')
    const content = q('.haven-shell__content')
    const layout = q('.parle-chat-layout')
    const main = q('.haven-shell__main')
    const chips = [...document.querySelectorAll('.parle-mode-rail button')].map((el) => {
      const r = el.getBoundingClientRect()
      return {
        label: (el.innerText || '').replace(/\s+/g, ' ').trim(),
        width: Math.round(r.width),
        height: Math.round(r.height),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
        overflow: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
        whiteSpace: getComputedStyle(el).whiteSpace,
      }
    })
    return {
      innerWidth: window.innerWidth,
      innerHeight: window.innerHeight,
      scrollY: window.scrollY,
      docScrollHeight: doc.scrollHeight,
      docClientHeight: doc.clientHeight,
      overflowX: Math.max(0, doc.scrollWidth - doc.clientWidth),
      overflowY: Math.max(0, doc.scrollHeight - doc.clientHeight),
      contentPadding: content ? getComputedStyle(content).padding : null,
      mainPaddingTop: main ? getComputedStyle(main).paddingTop : null,
      layout: box(layout),
      header: box(header),
      title: box(title),
      titleText: title ? title.textContent.trim() : null,
      titleVisible: title ? title.getBoundingClientRect().top >= 0 && title.getBoundingClientRect().bottom <= window.innerHeight : null,
      toggle: box(toggle),
      empty: box(empty),
      greeting: box(greeting),
      symbol: box(symbol),
      composer: box(composer),
      nav: box(nav),
      chips,
    }
  })
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
}

async function captureViewport(browser, viewport) {
  const context = await browser.newContext({
    viewport: { width: viewport.width, height: viewport.height },
    isMobile: viewport.isMobile,
    hasTouch: viewport.isMobile,
    deviceScaleFactor: viewport.isMobile ? 2 : 1,
    userAgent: viewport.isMobile
      ? 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.0 Mobile/15E148 Safari/604.1'
      : undefined,
  })
  const page = await context.newPage()
  await login(page, ORIGIN)
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
  await waitForChatReady(page, { timeout: 60_000 })
  await dismissNotices(page)
  await startNewChat(page)
  await page.waitForTimeout(700)
  await shot(page, `${viewport.name}-new-chat`)
  const empty = await measure(page)

  const field = page.getByPlaceholder(/or write what's on your mind/i).first()
  await field.fill('I had a long day and I need a quiet place to think.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.getByText(/stub-ok/i).first().waitFor({ timeout: 30_000 })
  await page.waitForTimeout(700)
  await shot(page, `${viewport.name}-existing-chat`)
  const thread = await measure(page)

  const prefs = page.getByRole('button', { name: 'Response preferences' }).last()
  await prefs.scrollIntoViewIfNeeded()
  await prefs.click()
  await page.getByRole('button', { name: 'Comfort first' }).waitFor({ timeout: 10_000 })
  await page.waitForTimeout(400)
  await shot(page, `${viewport.name}-preferences`)
  const preferences = await measure(page)

  await context.close()
  return { empty, thread, preferences }
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'msedge' })
  const evidence = { origin: ORIGIN, phase: PHASE, capturedAt: new Date().toISOString(), surfaces: [] }
  for (const viewport of VIEWPORTS) {
    const result = await captureViewport(browser, viewport)
    evidence.surfaces.push({ viewport: viewport.name, ...result })
    process.stdout.write(`captured ${PHASE} ${viewport.name}\n`)
  }
  fs.writeFileSync(path.join(__dirname, `${PHASE}-metrics.json`), JSON.stringify(evidence, null, 2))
  await browser.close()
  process.stdout.write(`P45C1_CAPTURED ${PHASE}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

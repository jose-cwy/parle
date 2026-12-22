const fs = require('fs')
const path = require('path')
const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = process.env.P45C_ORIGIN || 'http://127.0.0.1:3240'
const PHASE = process.env.P45C_PHASE || 'before'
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

async function dismissNotices(page) {
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const skip = page.getByRole('button', { name: /skip onboarding|skip for now/i })
  if (await skip.isVisible().catch(() => false)) await skip.click()
}

async function measure(page) {
  return page.evaluate(() => {
    const doc = document.documentElement
    const overflowX = Math.max(0, doc.scrollWidth - doc.clientWidth)
    const clipped = [...document.querySelectorAll('button, a, h1, h2, p, span, textarea')]
      .filter((el) => {
        const style = getComputedStyle(el)
        if (style.display === 'none' || style.visibility === 'hidden') return false
        const rect = el.getBoundingClientRect()
        if (rect.width < 2 || rect.height < 2) return false
        return el.scrollWidth > el.clientWidth + 2 && style.overflow !== 'visible'
      })
      .slice(0, 12)
      .map((el) => ({
        tag: el.tagName.toLowerCase(),
        text: (el.innerText || el.getAttribute('aria-label') || '').replace(/\s+/g, ' ').trim().slice(0, 80),
        scrollWidth: el.scrollWidth,
        clientWidth: el.clientWidth,
      }))
    const smallTargets = [...document.querySelectorAll('button, a, [role="button"]')]
      .filter((el) => {
        const rect = el.getBoundingClientRect()
        if (rect.width < 2 || rect.height < 2) return false
        if (rect.bottom < 0 || rect.top > window.innerHeight) return false
        return rect.width < 44 || rect.height < 44
      })
      .slice(0, 16)
      .map((el) => ({
        text: (el.getAttribute('aria-label') || el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 60),
        w: Math.round(el.getBoundingClientRect().width),
        h: Math.round(el.getBoundingClientRect().height),
      }))
    return {
      overflowX,
      clientWidth: doc.clientWidth,
      scrollWidth: doc.scrollWidth,
      clipped,
      smallTargets,
    }
  })
}

async function shot(page, name) {
  await page.screenshot({ path: path.join(OUT, `${name}.png`), fullPage: false })
}

async function captureSurface(browser, viewport, surface, fn) {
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
  const result = await fn(page)
  await context.close()
  return result
}

async function main() {
  fs.mkdirSync(OUT, { recursive: true })
  const browser = await chromium.launch({ channel: 'msedge' })
  const evidence = { origin: ORIGIN, phase: PHASE, capturedAt: new Date().toISOString(), surfaces: [] }

  for (const viewport of VIEWPORTS) {
    const landing = await captureSurface(browser, viewport, 'landing', async (page) => {
      await page.goto(`${ORIGIN}/`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
      await page.waitForTimeout(1200)
      await shot(page, `${viewport.name}-landing`)
      return measure(page)
    })
    evidence.surfaces.push({ viewport: viewport.name, surface: 'landing', ...landing })

    const dashboard = await captureSurface(browser, viewport, 'dashboard', async (page) => {
      await cookieLogin(page, EMAIL)
      await page.context().addCookies([
        {
          name: 'hs_session',
          value: (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value,
          url: ORIGIN,
        },
      ])
      await page.goto(`${ORIGIN}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
      await page.getByText(/This is your room/i).first().waitFor({ timeout: 30_000 })
      await page.waitForTimeout(800)
      await shot(page, `${viewport.name}-dashboard`)
      return measure(page)
    })
    evidence.surfaces.push({ viewport: viewport.name, surface: 'dashboard', ...dashboard })

    const chat = await captureSurface(browser, viewport, 'chat', async (page) => {
      await cookieLogin(page, EMAIL)
      const token = (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value
      await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
      await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
      await waitForChatReady(page, { timeout: 60_000 })
      await dismissNotices(page)
      await page.evaluate(() => {
        const scroll = document.querySelector('.parle-chat-main__scroll')
        if (scroll) scroll.scrollTop = scroll.scrollHeight
      })
      await page.waitForTimeout(600)
      await shot(page, `${viewport.name}-chat`)
      const empty = await measure(page)
      const field = page.getByPlaceholder(/or write what's on your mind/i).first()
      await field.fill('I had a long day and I need a quiet place to think.')
      await page.getByRole('button', { name: 'Send', exact: true }).click()
      await page.getByText(/stub-ok|quiet place|long day/i).first().waitFor({ timeout: 30_000 }).catch(() => {})
      await page.evaluate(() => {
        const scroll = document.querySelector('.parle-chat-main__scroll')
        if (scroll) scroll.scrollTop = scroll.scrollHeight
      })
      await page.waitForTimeout(800)
      await shot(page, `${viewport.name}-chat-thread`)
      return { empty, thread: await measure(page) }
    })
    evidence.surfaces.push({ viewport: viewport.name, surface: 'chat', ...chat })
  }

  const guest = await captureSurface(browser, VIEWPORTS[2], 'guest-chat', async (page) => {
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await waitForChatReady(page, { timeout: 60_000 })
    await page.waitForTimeout(800)
    await shot(page, '390-guest-chat-consent')
    const consent = await measure(page)
    await dismissNotices(page)
    await page.waitForTimeout(400)
    await shot(page, '390-guest-chat')
    return { consent, after: await measure(page) }
  })
  evidence.surfaces.push({ viewport: '390', surface: 'guest-chat', ...guest })

  fs.writeFileSync(path.join(__dirname, `${PHASE}-metrics.json`), JSON.stringify(evidence, null, 2))
  await browser.close()
  process.stdout.write(`P45C_CAPTURED ${PHASE} ${evidence.surfaces.length}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

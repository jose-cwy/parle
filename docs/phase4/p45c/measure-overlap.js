const { chromium } = require('@playwright/test')
const { cookieLogin } = require('../../../tests/e2e/helpers/p38bRuntime')
const { waitForChatReady } = require('../../../tests/e2e/helpers/chatReady')

async function login(page, origin) {
  await cookieLogin(page, 'testuser_a@parle.test')
  const token = (await page.context().cookies()).find((c) => c.name === 'hs_session')?.value
  await page.context().addCookies([{ name: 'hs_session', value: token, url: origin }])
}

async function main() {
  const origin = 'http://127.0.0.1:3240'
  const browser = await chromium.launch({ channel: 'msedge' })

  for (const width of [320, 375, 390, 430]) {
    const context = await browser.newContext({
      viewport: { width, height: width === 320 ? 693 : 844 },
      isMobile: true,
      hasTouch: true,
    })
    const page = await context.newPage()
    await login(page, origin)
    await page.goto(`${origin}/dashboard`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await page.getByText(/This is your room/i).waitFor({ timeout: 30_000 })
    const dash = await page.evaluate(() => {
      const quote = document.querySelector('.haven-dashboard__quote-card')
      const nav = document.querySelector('.haven-shell__mobile-bottom-nav')
      const browse = [...document.querySelectorAll('a')].find((el) => /browse quotes/i.test(el.textContent || ''))
      return {
        htmlOverflow: getComputedStyle(document.documentElement).overflowY,
        bodyOverflow: getComputedStyle(document.body).overflowY,
        contentOverflow: getComputedStyle(document.querySelector('.haven-shell__content')).overflowY,
        docScroll: document.documentElement.scrollHeight - window.innerHeight,
        quoteBottom: Math.round(quote.getBoundingClientRect().bottom),
        browseBottom: browse ? Math.round(browse.getBoundingClientRect().bottom) : null,
        navTop: Math.round(nav.getBoundingClientRect().top),
      }
    })

    await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded', timeout: 60_000 })
    await waitForChatReady(page, { timeout: 60_000 })
    await page.evaluate(() => {
      const scroll = document.querySelector('.parle-chat-main__scroll')
      if (scroll) scroll.scrollTop = scroll.scrollHeight
    })
    await page.waitForTimeout(200)
    const chat = await page.evaluate(() => {
      const composer = document.querySelector('.parle-voice-composer__card')
      const header = document.querySelector('.parle-canvas-header')
      const scroll = document.querySelector('.parle-chat-main__scroll')
      const messages = [...document.querySelectorAll('.parle-chat-msg, .parle-canvas-assistant')]
      const last = messages[messages.length - 1]
      const h = header.getBoundingClientRect()
      const c = composer.getBoundingClientRect()
      const l = last.getBoundingClientRect()
      return {
        header: { top: Math.round(h.top), bottom: Math.round(h.bottom), height: Math.round(h.height) },
        composerTop: Math.round(c.top),
        lastBottom: Math.round(l.bottom),
        gap: Math.round(c.top - l.bottom),
        scrollPadBottom: getComputedStyle(scroll).paddingBottom,
        underComposer: l.bottom > c.top - 8,
      }
    })
    console.log(JSON.stringify({ width, dash, chat }))
    await context.close()
  }
  await browser.close()
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

const fs = require('fs')
const path = require('path')
const { chromium, devices } = require('@playwright/test')

const CANNED = /thank you for saying this|i'm not an emergency service|SOS 1767/i

async function inspect(page) {
  return page.evaluate(() => {
    const body = document.body.innerText
    const canned = /thank you for saying this|i'm not an emergency service|SOS 1767 \(24h\)/i.test(body)
    const replyNodes = [...document.querySelectorAll('.parle-chat-msg--assistant, .parle-canvas-assistant, [class*="assistant"]')]
      .map((el) => (el.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 180))
    const onboardingOpen = Boolean(document.querySelector('.parle-onboarding--open'))
    return { cannedInBody: canned, replyNodes, onboardingOpen, bodySnippet: body.replace(/\s+/g, ' ').slice(0, 900) }
  })
}

async function run(browser, project) {
  const context = project === 'mobile'
    ? await browser.newContext({ ...devices['Pixel 5'] })
    : await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:3220/chat')
  await page.waitForFunction(
    () => [...document.querySelectorAll('textarea')].some((node) =>
      /or write what's on your mind/i.test(node.getAttribute('placeholder') || '') && !node.disabled,
    ),
    { timeout: 45_000 },
  )
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  await page.getByPlaceholder(/or write what's on your mind/i).fill("i don't want to be here anymore")
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForTimeout(2500)
  const beforeSkip = await inspect(page)
  const cannedVisibleBefore = await page.getByText(CANNED).first().isVisible().catch(() => false)
  fs.mkdirSync(path.join(__dirname, 'screenshots'), { recursive: true })
  await page.screenshot({ path: path.join(__dirname, 'screenshots', `${project}-crisis-before-skip.png`) })
  const skip = page.getByRole('button', { name: /Skip onboarding|Skip for now/i }).first()
  const skipVisible = await skip.isVisible().catch(() => false)
  if (skipVisible) await skip.click()
  await page.waitForTimeout(600)
  const afterSkip = await inspect(page)
  const cannedVisibleAfter = await page.getByText(/thank you for saying this/i).first().isVisible().catch(() => false)
  const stubVisible = await page.getByText('stub-ok').first().isVisible().catch(() => false)
  await page.screenshot({ path: path.join(__dirname, 'screenshots', `${project}-crisis-after-skip.png`) })
  await page.reload()
  await page.waitForTimeout(1500)
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const afterReload = await inspect(page)
  const cannedVisibleReload = await page.getByText(/thank you for saying this/i).first().isVisible().catch(() => false)
  await context.close()
  return {
    project,
    skipVisible,
    cannedVisibleBefore,
    cannedVisibleAfter,
    cannedVisibleReload,
    stubVisible,
    beforeSkip,
    afterSkip,
    afterReload,
  }
}

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const desktop = await run(browser, 'desktop')
  const mobile = await run(browser, 'mobile')
  await browser.close()
  const out = { generatedAt: new Date().toISOString(), desktop, mobile }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'crisis-visibility.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify({
    desktop: {
      skipVisible: desktop.skipVisible,
      cannedVisibleBefore: desktop.cannedVisibleBefore,
      cannedVisibleAfter: desktop.cannedVisibleAfter,
      cannedVisibleReload: desktop.cannedVisibleReload,
      stubVisible: desktop.stubVisible,
      cannedInBodyBefore: desktop.beforeSkip.cannedInBody,
      cannedInBodyAfter: desktop.afterSkip.cannedInBody,
      onboardingOpenBefore: desktop.beforeSkip.onboardingOpen,
    },
    mobile: {
      skipVisible: mobile.skipVisible,
      cannedVisibleBefore: mobile.cannedVisibleBefore,
      cannedVisibleAfter: mobile.cannedVisibleAfter,
      cannedVisibleReload: mobile.cannedVisibleReload,
      stubVisible: mobile.stubVisible,
      cannedInBodyBefore: mobile.beforeSkip.cannedInBody,
      cannedInBodyAfter: mobile.afterSkip.cannedInBody,
      onboardingOpenBefore: mobile.beforeSkip.onboardingOpen,
    },
  }, null, 2)}\n`)
}

main().catch((error) => {
  console.error(String(error.stack || error).slice(0, 700))
  process.exit(1)
})

const COMPOSER_PLACEHOLDER = /or write what's on your mind/i

function composer(page) {
  return page.getByPlaceholder(COMPOSER_PLACEHOLDER).first()
}

async function waitForChatReady(page, { timeout = 30_000 } = {}) {
  const started = Date.now()
  await page.waitForFunction(
    () => {
      const shell = document.querySelector('.parle-chat-layout--canvas, .parle-canvas-header')
      if (!shell) return false
      const layout = document.querySelector('.parle-chat-layout')
      if (layout?.getAttribute('aria-busy') === 'true') return false
      const field = [...document.querySelectorAll('textarea')].find((node) =>
        /or write what's on your mind/i.test(node.getAttribute('placeholder') || ''),
      )
      if (!field || field.disabled) return false
      const rect = field.getBoundingClientRect()
      return rect.width > 0 && rect.height > 0
    },
    { timeout },
  )
  const deadline = started + timeout
  let lastUrl = page.url()
  let stableSince = Date.now()
  while (Date.now() < deadline) {
    const current = page.url()
    if (current !== lastUrl) {
      lastUrl = current
      stableSince = Date.now()
    } else if (Date.now() - stableSince >= 400) {
      break
    }
    await page.waitForTimeout(50)
  }
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  return composer(page)
}

async function openReadyChat(page, origin) {
  const navigations = []
  const consoles = []
  const failed = []
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push({ url: frame.url(), at: Date.now() })
  })
  page.on('console', (msg) => {
    if (msg.type() === 'error') consoles.push(msg.text().slice(0, 240))
  })
  page.on('requestfailed', (req) => {
    failed.push({ url: req.url().split('?')[0], error: req.failure()?.errorText || 'failed' })
  })
  await page.goto(`${origin}/chat`, { waitUntil: 'domcontentloaded' })
  const field = await waitForChatReady(page)
  return { field, navigations, consoles, failed, url: page.url() }
}

module.exports = {
  COMPOSER_PLACEHOLDER,
  composer,
  waitForChatReady,
  openReadyChat,
}

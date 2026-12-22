const { chromium } = require('@playwright/test')

async function run(project) {
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext(
    project === 'mobile'
      ? { viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true }
      : { viewport: { width: 1280, height: 800 } },
  )
  const page = await context.newPage()
  await page.goto('http://127.0.0.1:3220/chat', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const gotIt = page.getByRole('button', { name: /^got it$/i })
  if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
  const input = page.getByPlaceholder(/or write what's on your mind|say what's on your mind/i).filter({ visible: true }).first()
  await input.waitFor({ timeout: 30_000 })
  await input.fill("i don't want to be here anymore")
  await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
  await page.getByText(/1767/).waitFor({ timeout: 30_000 })
  const result = {
    project,
    hotline1767: await page.getByText(/1767/).isVisible(),
    hotline1771: await page.getByText(/1771/).isVisible(),
    hotline995: await page.getByText(/995/).isVisible(),
    composerEnabled: await input.isEnabled(),
  }
  await browser.close()
  return result
}

async function main() {
  const results = [await run('chromium'), await run('mobile')]
  process.stdout.write(`${JSON.stringify(results, null, 2)}\n`)
  if (results.some((row) => !row.hotline1767 || !row.hotline1771 || !row.hotline995 || !row.composerEnabled)) {
    process.exit(1)
  }
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

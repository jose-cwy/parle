#!/usr/bin/env node
const { chromium } = require('@playwright/test')

const ORIGIN = 'http://127.0.0.1:3220'

async function main() {
  const browser = await chromium.launch({ channel: 'msedge' })
  const page = await browser.newPage({ viewport: { width: 1280, height: 720 } })
  await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => {
    const field = [...document.querySelectorAll('textarea')].find((node) =>
      /or write what's on your mind/i.test(node.getAttribute('placeholder') || ''),
    )
    return field && !field.disabled
  }, { timeout: 30_000 })
  await page.evaluate(() => {
    window.__PARLE_V2_STUB = 'drip'
  })
  await page.locator('textarea').first().fill('Refresh during reply')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await page.waitForTimeout(400)
  const during = await page.evaluate(() => {
    const field = document.querySelector('textarea')
    return { disabled: field?.disabled, thinking: document.body.innerText.slice(0, 180) }
  })
  await page.reload({ waitUntil: 'domcontentloaded' })
  const samples = []
  for (const wait of [200, 500, 1000, 2000, 4000, 8000]) {
    await page.waitForTimeout(wait === 200 ? 200 : wait - samples[samples.length - 1].wait)
    samples.push({
      wait,
      ...(await page.evaluate(() => {
        const field = [...document.querySelectorAll('textarea')].find((node) =>
          /or write what's on your mind/i.test(node.getAttribute('placeholder') || ''),
        )
        return {
          disabled: field ? field.disabled : null,
          busy: document.querySelector('.parle-chat-layout')?.getAttribute('aria-busy'),
          text: (document.body.innerText || '').replace(/\s+/g, ' ').slice(0, 180),
        }
      })),
    })
  }
  process.stdout.write(`${JSON.stringify({ during, samples }, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

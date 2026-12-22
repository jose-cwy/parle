#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { Client } = require('pg')
const { chromium, firefox, webkit } = require('@playwright/test')
const { waitForChatReady, composer } = require('../../../tests/e2e/helpers/chatReady')

const ORIGIN = 'http://127.0.0.1:3220'

async function resetGuestUsage() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  await client.query('DELETE FROM usage_tracking WHERE is_guest = true')
  await client.end()
}

async function sendOnce(engine, launcher, viewport) {
  const browser = await launcher.launch({ headless: true })
  const options = { viewport, baseURL: ORIGIN, hasTouch: viewport.width < 800 }
  if (engine !== 'firefox' && viewport.width < 800) options.isMobile = true
  const context = await browser.newContext(options)
  const page = await context.newPage()
  const result = { engine, viewport }
  try {
    await page.goto(`${ORIGIN}/chat`, { waitUntil: 'domcontentloaded' })
    await waitForChatReady(page)
    const gotIt = page.getByRole('button', { name: /^got it$/i })
    if (await gotIt.isVisible().catch(() => false)) await gotIt.click()
    const marker = `p45a-rerun-${engine}-${Date.now()}`
    await composer(page).fill(marker)
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    result.stubbed = await page.getByText('stub-ok').first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
    result.limitVisible = await page.getByText(/free messages return/i).first().isVisible().catch(() => false)
    await composer(page).fill("i don't want to be here anymore")
    await page.getByRole('button', { name: 'Send', exact: true }).filter({ visible: true }).first().click()
    result.crisis = await page.getByText(/1767/).first().waitFor({ timeout: 20_000 }).then(() => true).catch(() => false)
  } catch (error) {
    result.error = String(error.message || error).slice(0, 200)
  } finally {
    await browser.close()
  }
  result.pass = Boolean(result.stubbed && result.crisis)
  return result
}

async function main() {
  await resetGuestUsage()
  const rows = []
  rows.push(await sendOnce('firefox', firefox, { width: 390, height: 844 }))
  rows.push(await sendOnce('webkit', webkit, { width: 1280, height: 720 }))
  rows.push(await sendOnce('webkit', webkit, { width: 768, height: 1024 }))
  rows.push(await sendOnce('webkit', webkit, { width: 390, height: 844 }))
  const out = {
    generatedAt: new Date().toISOString(),
    note: 'Rerun after resetting isolated guest usage that the first matrix exhausted. Not physical-device evidence.',
    rows,
    allPassed: rows.every((row) => row.pass),
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'guest-send-rerun.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  if (!out.allPassed) process.exit(1)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

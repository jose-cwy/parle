#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')
const { chromium } = require('@playwright/test')
const { Client } = require('pg')
const { signToken } = require('../../../lib/auth')
const { loadEnvLocal } = require('../../../tests/helpers/loadEnvLocal')

loadEnvLocal()

async function main() {
  const ORIGIN = 'http://127.0.0.1:3222'
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  const client = new Client({ connectionString: runtime.databaseUrl, ssl: false })
  await client.connect()
  const found = await client.query("SELECT id, email FROM users WHERE lower(email) = lower('testuser_guest_empty@parle.test')")
  await client.end()
  const token = signToken({ id: found.rows[0].id, email: found.rows[0].email })
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } })
  const page = await context.newPage()
  await page.context().addCookies([{ name: 'hs_session', value: token, url: ORIGIN }])
  const deletes = []
  await page.route('**/api/chapters/**', (route) => {
    if (route.request().method() === 'DELETE') {
      deletes.push(route.request().url())
      return route.fulfill({ status: 500, contentType: 'application/json', body: JSON.stringify({ error: 'fail' }) })
    }
    return route.continue()
  })
  await page.goto(`${ORIGIN}/chapters`)
  await page.getByRole('heading', { name: 'Chapters.' }).waitFor({ timeout: 20_000 })
  await page.getByRole('button', { name: /Sun, 20 Dec/i }).first().click()
  await page.getByRole('button', { name: /^Delete$/i }).waitFor({ timeout: 10_000 })
  await page.getByRole('button', { name: /^Delete$/i }).click()
  const confirmVisible = await page.getByRole('button', { name: /Delete chapter/i }).waitFor({ timeout: 5_000 }).then(() => true).catch(() => false)
  if (confirmVisible) await page.getByRole('button', { name: /Delete chapter/i }).click()
  await page.waitForTimeout(800)
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ')
  const out = {
    confirmVisible,
    deletes,
    errorVisible: /could not be fully removed/i.test(body),
    savedVisible: /Saved · private/i.test(body),
    sample: body.slice(0, 400),
  }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'chapters-delete-fail-desktop.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

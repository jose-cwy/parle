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
  await page.goto(`${ORIGIN}/chapters`)
  await page.getByRole('heading', { name: 'Chapters.' }).waitFor({ timeout: 20_000 })
  const listed = await page.evaluate(async () => (await fetch('/api/chapters')).json())
  const buttons = await page.locator('button').evaluateAll((nodes) => nodes.map((n) => n.textContent.trim()).filter(Boolean))
  const body = (await page.locator('body').innerText()).replace(/\s+/g, ' ').slice(0, 500)
  fs.mkdirSync(path.join(__dirname, 'browser'), { recursive: true })
  await page.screenshot({ path: path.join(__dirname, 'browser', 'desktop-chapters-delete-probe.png') })
  const out = { count: listed.length, first: listed[0] || null, buttons, body }
  fs.writeFileSync(path.join(__dirname, 'evidence', 'chapters-delete-probe.json'), JSON.stringify(out, null, 2))
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
  await browser.close()
}

main().catch((error) => {
  console.error(String(error.stack || error))
  process.exit(1)
})

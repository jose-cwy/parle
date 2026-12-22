const https = require('https')
const { chromium } = require('@playwright/test')

function get(url) {
  return new Promise((resolve) => {
    const req = https.get(url, { rejectUnauthorized: false }, (res) => {
      resolve({ url, status: res.statusCode })
      res.resume()
    })
    req.on('error', (error) => resolve({ url, error: error.message }))
  })
}

async function main() {
  const pages = await Promise.all([
    get('https://127.0.0.1:3243/chat'),
    get('https://192.168.68.57:3243/chat'),
  ])
  const browser = await chromium.launch({ channel: 'msedge' })
  const context = await browser.newContext({ ignoreHTTPSErrors: true })
  const page = await context.newPage()
  await page.goto('https://127.0.0.1:3243/chat', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const local = await page.evaluate(() => ({
    href: location.href,
    protocol: location.protocol,
    isSecureContext: window.isSecureContext,
  }))
  await page.goto('https://192.168.68.57:3243/chat', { waitUntil: 'domcontentloaded', timeout: 60_000 })
  const lan = await page.evaluate(() => ({
    href: location.href,
    protocol: location.protocol,
    isSecureContext: window.isSecureContext,
  }))
  await browser.close()
  const out = {
    checkedAt: new Date().toISOString(),
    http: pages,
    browserAcceptedCert: { local, lan },
    note: 'Playwright ignoreHTTPSErrors accepts the test certificate. Founder iPhone Safari must show a trusted lock, not Not Secure, before treating the session as a secure context.',
  }
  process.stdout.write(`${JSON.stringify(out, null, 2)}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

const fs = require('fs')
const path = require('path')
const test = require('node:test')
const assert = require('node:assert/strict')

test('official Parlé colour tokens are centralized for reuse', () => {
  const css = fs.readFileSync(path.join(__dirname, '../../styles/tokens.css'), 'utf8')
  const required = {
    '--parle-lavender:': '#9079b0',
    '--parle-primary:': '#796397',
    '--parle-lilac:': '#f0ebf7',
    '--parle-cream:': '#faf8f3',
    '--parle-gold:': '#c5ad85',
    '--parle-champagne:': '#f5efe4',
    '--parle-gold-dark:': '#8a704b',
    '--parle-white:': '#ffffff',
    '--parle-text:': '#292435',
    '--parle-muted:': '#6b6473',
    '--parle-border:': '#dfdce3',
    '--parle-border-warm:': '#e2ddd6',
  }
  for (const [token, value] of Object.entries(required)) {
    assert.match(css, new RegExp(`${token}\\s*${value}`, 'i'), `${token} ${value}`)
  }
})

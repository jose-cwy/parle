#!/usr/bin/env node
/**
 * Retire active quotes whose provenance or permitted use is not established.
 * Keeps verified Wilde lines. Does not generate replacements.
 */
const fs = require('fs')
const path = require('path')

const file = path.join(__dirname, '..', 'data', 'quotes.json')
const data = JSON.parse(fs.readFileSync(file, 'utf8'))
const retired = []
const next = {}

for (const [chapter, rows] of Object.entries(data)) {
  next[chapter] = []
  for (const row of rows) {
    const verified = String(row.attribution || '') === 'verified'
      && String(row.author || '').toLowerCase() === 'oscar wilde'
      && String(row.source || '').trim()
    if (verified) next[chapter].push(row)
    else retired.push({ id: row.id, chapter, text: row.text, author: row.author, attribution: row.attribution || null })
  }
}

fs.writeFileSync(file, `${JSON.stringify(next, null, 2)}\n`)
const retiredPath = path.join(__dirname, '..', 'data', 'quotes-retired.json')
fs.writeFileSync(retiredPath, `${JSON.stringify({ retiredAt: '2026-12-19', reason: 'provenance_or_permitted_use_unestablished', quotes: retired }, null, 2)}\n`)
process.stdout.write(`active=${Object.values(next).reduce((n, rows) => n + rows.length, 0)} retired=${retired.length}\n`)

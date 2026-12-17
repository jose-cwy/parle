const fs = require('fs')
const path = require('path')

const file = path.join(__dirname, '../data/quotes.json')
const data = JSON.parse(fs.readFileSync(file, 'utf8'))

const restoreWilde = {
  10: 'An Ideal Husband / Phrases and Philosophies for the Use of the Young',
  17: "Lord Arthur Savile's Crime",
}

const retire = new Set([1, 5, 7, 8, 9, 20, 23, 27])

for (const [chapter, rows] of Object.entries(data)) {
  data[chapter] = rows
    .filter((row) => !retire.has(Number(row.id)))
    .map((row) => {
      const next = { ...row }
      const id = Number(next.id)
      if (restoreWilde[id]) {
        next.author = 'Oscar Wilde'
        next.source = restoreWilde[id]
        next.attribution = 'verified'
      } else if (String(next.author).toLowerCase() === 'parlé' || next.attribution === 'parle-original') {
        next.author = 'parlé'
        next.attribution = 'parle-collection'
        next.source = 'Parlé collection (repository editorial, 2026-06-12)'
      }
      return next
    })
}

fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)

const counts = { total: 0, wilde: 0, parle: 0, other: 0 }
for (const rows of Object.values(data)) {
  for (const row of rows) {
    counts.total += 1
    if (row.author === 'Oscar Wilde') counts.wilde += 1
    else if (row.author === 'parlé') counts.parle += 1
    else counts.other += 1
  }
}
console.log(JSON.stringify({ retired: [...retire], ...counts }))

const fs = require('fs')
const path = require('path')

const file = path.join(__dirname, '../data/quotes.json')
const data = JSON.parse(fs.readFileSync(file, 'utf8'))

const verified = {
  2: 'The Ballad of Reading Gaol',
  3: 'De Profundis',
  4: 'The Soul of Man under Socialism',
  6: 'A Woman of No Importance',
  11: 'The Picture of Dorian Gray',
  13: 'The Picture of Dorian Gray',
  14: 'recorded remark',
  16: 'The Picture of Dorian Gray',
  18: 'The Picture of Dorian Gray',
  19: "Lady Windermere's Fan",
  21: 'The Soul of Man under Socialism',
  22: 'The Importance of Being Earnest',
  24: 'The Picture of Dorian Gray',
  25: 'The Picture of Dorian Gray',
}
const unattribute = new Set([1, 5, 7, 8, 9, 10, 17, 20, 23])
const remove = new Set([12, 15])

for (const [chapter, rows] of Object.entries(data)) {
  data[chapter] = rows
    .filter((row) => !remove.has(Number(row.id)))
    .map((row) => {
      const next = { ...row }
      delete next.public_domain
      const id = Number(next.id)
      if (verified[id]) {
        next.author = 'Oscar Wilde'
        next.source = verified[id]
        next.attribution = 'verified'
      } else if (unattribute.has(id)) {
        next.author = 'Unattributed'
        next.attribution = 'unverified'
        delete next.source
      } else if (String(next.author).toLowerCase() === 'parlé') {
        next.author = 'parlé'
        next.attribution = 'parle-original'
      }
      return next
    })
}

fs.writeFileSync(file, `${JSON.stringify(data, null, 2)}\n`)

const counts = { total: 0, wilde: 0, unattr: 0, parle: 0, removed: 2 }
for (const rows of Object.values(data)) {
  for (const row of rows) {
    counts.total += 1
    if (row.author === 'Oscar Wilde') counts.wilde += 1
    if (row.author === 'Unattributed') counts.unattr += 1
    if (row.author === 'parlé') counts.parle += 1
  }
}
console.log(JSON.stringify(counts))

const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')

const root = path.join(__dirname, '../..')
const read = (rel) => fs.readFileSync(path.join(root, rel), 'utf8')

test('Journal UI can delete a page, states privacy accurately, and does not POST gamification progress', () => {
  const journal = read('components/haven/HavenJournal.js')
  assert.doesNotMatch(journal, /Save today/)
  assert.match(journal, /method: 'DELETE'/)
  assert.equal(journal.includes('/api/gamification/progress'), false)
  assert.match(journal, /encrypted at rest/)
  assert.match(journal, /not automatically sent to the AI/)
  assert.doesNotMatch(journal, /Nothing you write here is shared, scored, or sent anywhere/)
})

test('Quotes UI does not POST /api/quotes/read', () => {
  const quotes = read('components/haven/HavenQuotes.js')
  assert.equal(quotes.includes('/api/quotes/read'), false)
})

test('no UI calls /api/chat/reflect; journal is not wired into memory processing', () => {
  const haven = fs.readdirSync(path.join(root, 'components/haven')).filter((f) => f.endsWith('.js'))
  for (const file of haven) {
    const src = read(`components/haven/${file}`)
    assert.equal(src.includes('/api/chat/reflect'), false, file)
  }
  const memory = read('lib/parle/livingMemoryOps.js')
  const sessionEnd = read('lib/parle/sessionEndMemory.js')
  assert.equal(memory.includes('listJournalEntries'), false)
  assert.equal(sessionEnd.includes('listJournalEntries'), false)
  assert.equal(memory.includes("FROM diary"), false)
})

test('quotes.json chapter inventory and duplication', () => {
  const data = JSON.parse(read('data/quotes.json'))
  const chapters = Object.keys(data)
  assert.deepEqual(chapters, ['Heartbreak', 'Healing', 'Self-Worth', 'Letting Go', 'Moving On'])
  const texts = []
  let parle = 0
  let wilde = 0
  for (const [chapter, rows] of Object.entries(data)) {
    assert.ok(Array.isArray(rows) && rows.length > 0, chapter)
    for (const row of rows) {
      texts.push(String(row.text || '').toLowerCase())
      if (String(row.author).toLowerCase() === 'parlé') parle += 1
      if (String(row.author).toLowerCase() === 'oscar wilde') wilde += 1
    }
  }
  const dupes = texts.filter((t, i) => texts.indexOf(t) !== i)
  assert.equal(dupes.length, 0)
  assert.equal(parle, 0)
  assert.equal(wilde, 16)
  assert.equal(texts.length, 16)
  assert.ok(!texts.includes('be yourself; everyone else is already taken.'))
  assert.ok(!texts.includes('you don\'t miss them. you miss who you were when you were with them.'))
})

test('Canvas V2 navigation keeps Moments and omits Journal and Quotes', () => {
  const sidebar = read('components/haven/ParleChatSidebarV2.js')
  assert.match(sidebar, /Moments/)
  assert.doesNotMatch(sidebar, /href: '\/journal'|\/journal/)
  assert.doesNotMatch(sidebar, /\/quotes/)
  const appShell = read('components/AppShell.js')
  assert.match(appShell, /\/chapters/)
  assert.match(appShell, /label: 'Chat'/)
  assert.match(appShell, /Journal archive|Historical Journal/)
  assert.match(appShell, /\/quotes/)
  const routes = read('lib/routes.js')
  assert.match(routes, /PROTECTED_APP_ROUTES = \['\/dashboard', '\/chapters', '\/journal', '\/quotes'\]/)
})

#!/usr/bin/env node
const fs = require('fs')
const path = require('path')

function load(rel) {
  return JSON.parse(fs.readFileSync(path.join(__dirname, rel), 'utf8'))
}

function navSummary(data) {
  const rows = []
  for (const project of ['desktop', 'mobile']) {
    for (const group of ['guest', 'authed']) {
      for (const row of data[project][group] || []) {
        rows.push({
          project,
          group,
          kind: row.kind,
          path: row.path,
          at100Blank: Boolean(row.at100?.blank),
          at100Branded: Boolean(row.at100?.branded),
          at100Loading: Boolean(row.at100?.loading),
          at200Blank: Boolean(row.at200?.blank),
          at200Branded: Boolean(row.at200?.branded),
          at200Loading: Boolean(row.at200?.loading),
          at200Sample: row.at200?.sample || '',
          interactiveMs: row.interactiveMs,
        })
      }
    }
    for (const hop of data[project].hops || []) {
      rows.push({
        project,
        group: 'hop',
        kind: hop.kind,
        path: `${hop.fromPath} -> ${hop.toPath}`,
        at100Blank: Boolean(hop.at100?.blank),
        at100Branded: Boolean(hop.at100?.branded),
        at100Loading: Boolean(hop.at100?.loading),
        at200Blank: Boolean(hop.at200?.blank),
        at200Branded: Boolean(hop.at200?.branded),
        at200Loading: Boolean(hop.at200?.loading),
        at200Sample: hop.at200?.sample || '',
        interactiveMs: hop.interactiveMs,
      })
    }
  }
  const interactive = rows.map((r) => r.interactiveMs).filter((n) => typeof n === 'number')
  return {
    generatedAt: data.generatedAt,
    samples: rows.length,
    at100Blank: rows.filter((r) => r.at100Blank).length,
    at200Blank: rows.filter((r) => r.at200Blank).length,
    at200Unbranded: rows.filter((r) => !r.at200Branded).length,
    at200Loading: rows.filter((r) => r.at200Loading).length,
    interactiveMin: interactive.length ? Math.min(...interactive) : null,
    interactiveMax: interactive.length ? Math.max(...interactive) : null,
    interactiveMedian: interactive.length
      ? interactive.slice().sort((a, b) => a - b)[Math.floor(interactive.length / 2)]
      : null,
    quotesFail: rows.filter((r) => /Quotes could not load/i.test(r.at200Sample)).length,
    rows,
  }
}

function blankSummary(data) {
  const hops = []
  for (const project of ['desktop', 'mobile']) {
    for (const hop of data[project].hops || []) {
      const timeline = hop.timeline || []
      const firstFeedback = timeline.find((s) => s.feedback || s.busy)
      const firstContent = timeline.find((s) => (s.mainLen || 0) > 8)
      hops.push({
        project,
        expectPath: hop.expectPath,
        firstAt: timeline[0]?.at ?? null,
        firstFeedbackAt: firstFeedback?.at ?? null,
        firstContentAt: firstContent?.at ?? null,
        firstMainLen: timeline[0]?.mainLen ?? null,
        doneFeedback: Boolean(hop.done?.feedback),
      })
    }
  }
  return { generatedAt: data.generatedAt, hops }
}

const out = {
  beforeNav: navSummary(load('before/nav-next-start.json')),
  afterNav: navSummary(load('after/nav-next-start.json')),
  beforeBlank: blankSummary(load('before/blank-probe.json')),
  afterBlank: blankSummary(load('after/blank-probe.json')),
  beforeJourneys: load('before/journeys.json'),
  afterJourneys: load('after/journeys.json'),
}
fs.writeFileSync(path.join(__dirname, 'evidence', 'measurement-summary.json'), JSON.stringify(out, null, 2))
process.stdout.write(`${JSON.stringify({
  beforeNav: { ...out.beforeNav, rows: undefined },
  afterNav: { ...out.afterNav, rows: undefined },
  beforeBlankFeedback: out.beforeBlank.hops.map((h) => h.firstFeedbackAt),
  afterBlankFeedback: out.afterBlank.hops.map((h) => h.firstFeedbackAt),
}, null, 2)}\n`)

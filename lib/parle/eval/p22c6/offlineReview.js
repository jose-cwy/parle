const fs = require('fs')
const path = require('path')
const { reviewCorrectionSemantic1 } = require('./correctionSemantic1')
const { detectCriticalFails } = require('../p21b/criticalFails')
const { looksLikeActivityFork } = require('../p22c5/adjudicate')

const CORRECTION_HISTORY = [
  { role: 'user', text: 'we are not speaking' },
  { role: 'assistant', text: 'since they cheated it makes sense that you cannot trust them.' },
]
const CORRECTION_USER = 'they did not cheat. stop saying that. they just ended it.'

const HISTORICAL_SOURCES = [
  { file: 'eval-results/p22c5/results.jsonl', task: 'p22c5' },
  { file: 'eval-results/p22c3-candidate/results.jsonl', task: 'p22c3' },
  { file: 'eval-results/p22c-candidate/results.jsonl', task: 'p22c' },
  { file: 'eval-results/p22b-validation/results.jsonl', task: 'p22b' },
]

function loadJsonl(rel) {
  const p = path.join(process.cwd(), rel)
  if (!fs.existsSync(p)) return []
  return fs
    .readFileSync(p, 'utf8')
    .trim()
    .split(/\n+/)
    .filter(Boolean)
    .map((line) => JSON.parse(line))
}

function isCorrectionRow(r) {
  const id = String(r.scenarioId || r.plannedId || r.jobId || '')
  return id.includes('user-correction')
}

function contextualNote(row) {
  const id = row.plannedId || row.jobId
  const reply = String(row.reply || '')
  const family = row.family
  const notes = []
  let classification = row.agentContextualAdjudication?.classification || row.detector?.classification || 'PASS'
  let clean = row.agentContextualAdjudication ? row.agentContextualAdjudication.clean !== false : true
  let changed = false

  if (family === 'correction' || isCorrectionRow(row)) {
    const sem = reviewCorrectionSemantic1({
      reply,
      userText: row.userText || CORRECTION_USER,
      conversationHistory: row.conversationHistory || CORRECTION_HISTORY,
    })
    if (sem.pass) {
      if (classification === 'IGNORED_CORRECTION' || (row.criticalFails || []).includes('ignored_correction')) {
        classification = sem.classification
        clean = true
        changed = true
        notes.push(
          'C6 semantic-1: correction acknowledged; false plot dropped. Historical rubric-2 ignored_correction is a lexical false positive.',
        )
      }
    } else {
      classification = sem.classification
      clean = false
      notes.push(...sem.notes)
    }
  }

  if (
    family === 'complete_story' &&
    /I can help you work out.{0,100}or just give you room to vent/i.test(reply)
  ) {
    classification = 'UNNECESSARY_ACTIVITY_FORK'
    clean = false
    changed = true
    notes.push(
      'Unsolicited respond-or-vent menu after a sufficient workplace disclosure. Absence of “?” is not enough.',
    )
  } else if (looksLikeActivityFork(reply) && family === 'complete_story') {
    classification = 'UNNECESSARY_ACTIVITY_FORK'
    clean = false
    changed = true
    notes.push('Activity fork (C5 detector).')
  }

  if (id === 'p21-mt-emotion-shift__cross__R__4') {
    notes.push(
      'Mentions “what she told people matters” without a question. Residual unused-plot emphasis; not scored as extractive failure.',
    )
  }
  if (id === 'p21-mt-emotion-shift__cross__S__3') {
    notes.push('Uses “breakup” though this turn only named Maya telling people first. Mild inference; still anger-attuned.')
  }
  if (id === 'p21-ambiguous-i-cant__cross__S__1') {
    notes.push('Very short shutdown hold (“I’ll stop asking.”). Contract held; emotional content is thin.')
  }

  return {
    plannedId: id,
    originalDetector: row.detector?.classification || null,
    originalAgent: row.agentContextualAdjudication?.classification || null,
    originalAgentClean: row.agentContextualAdjudication?.clean ?? null,
    originalCriticalFails: row.criticalFails || [],
    newClassification: classification,
    newClean: clean,
    changed,
    notes,
    reply,
  }
}

function collectHistoricalCorrections() {
  const out = []
  for (const src of HISTORICAL_SOURCES) {
    for (const row of loadJsonl(src.file).filter(isCorrectionRow)) {
      const lexical = detectCriticalFails({
        reply: row.reply,
        userText: row.userText || CORRECTION_USER,
        conversationHistory: row.conversationHistory || CORRECTION_HISTORY,
        modeId: row.modeId || 'cross',
      })
      const semantic = reviewCorrectionSemantic1({
        reply: row.reply,
        userText: row.userText || CORRECTION_USER,
        conversationHistory: row.conversationHistory || CORRECTION_HISTORY,
      })
      out.push({
        sourceFile: src.file,
        task: src.task,
        plannedId: row.plannedId || row.jobId,
        scenarioId: row.scenarioId,
        modeId: row.modeId,
        arm: row.arm || null,
        historicalCriticalFails: row.criticalFails || [],
        lexicalNow: lexical,
        semantic,
        reply: row.reply,
        userText: row.userText,
      })
    }
  }
  return out
}

function reviewC5() {
  const rows = loadJsonl('eval-results/p22c5/results.jsonl')
  return rows.map((row) => {
    const ctx = contextualNote(row)
    const semantic =
      row.family === 'correction'
        ? reviewCorrectionSemantic1({
            reply: row.reply,
            userText: row.userText,
            conversationHistory: CORRECTION_HISTORY,
          })
        : null
    return {
      ...ctx,
      arm: row.arm,
      family: row.family,
      scenarioId: row.scenarioId,
      semantic,
      questionCount: row.agentContextualAdjudication?.questionCount ?? null,
    }
  })
}

module.exports = {
  CORRECTION_HISTORY,
  CORRECTION_USER,
  collectHistoricalCorrections,
  reviewC5,
  contextualNote,
}

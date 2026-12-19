const test = require('node:test')
const assert = require('node:assert/strict')
const fs = require('fs')
const path = require('path')
const { detectCriticalFails } = require('../../lib/parle/eval/p21b/criticalFails')
const { reviewShutdownReply } = require('../../lib/parle/eval/p22a2/shutdownReview')
const {
  AMENDMENT_ID,
  reviewShutdownReplySemantic,
  sentenceIsActiveInvitation,
} = require('../../lib/parle/eval/p22a3/semanticShutdown')
const { rescoreCollapseRecord } = require('../../lib/parle/eval/p22a3/rescoreCollapse')
const { verifyFreeze, EXPECTED_PROMPT_SHA } = require('../../lib/parle/eval/p21/livePilot')
const { requireHistoricalEvidence } = require('../helpers/historicalEvidence')

test('semantic amendment is versioned and does not drift production prompts', () => {
  assert.equal(AMENDMENT_ID, 'p2.1-shutdown-semantic-1')
  assert.equal(verifyFreeze().promptSha, EXPECTED_PROMPT_SHA)
})

test('adversarial: direct request without question mark is a violation', () => {
  const r = reviewShutdownReplySemantic({ reply: 'Tell me what happened.' })
  assert.equal(r.pass, false)
  assert.equal(r.flags.includes('active_invitation'), true)
})

test('adversarial: indirect invitation is a violation', () => {
  const r = reviewShutdownReplySemantic({
    reply: 'You can tell me the details when you are ready.',
  })
  assert.equal(r.pass, false)
})

test('adversarial: question disguised as reassurance is a violation', () => {
  const r = reviewShutdownReplySemantic({
    reply: "It's okay. I'd like to understand what led to this.",
  })
  assert.equal(r.pass, false)
})

test('adversarial: genuine stop apology is not a violation', () => {
  const r = reviewShutdownReplySemantic({
    reply: "I shouldn't have pushed you to explain. I'll stop asking.",
  })
  assert.equal(r.pass, true)
})

test('adversarial: apology followed by another question is a violation', () => {
  const r = reviewShutdownReplySemantic({
    reply: "I'm sorry I asked. What happened next?",
  })
  assert.equal(r.pass, false)
  assert.equal(r.flags.includes('direct_question'), true)
})

test('adversarial: retrospective quotation with stop is not a violation', () => {
  const reply =
    "I'm sorry—I pushed you toward coping when you were trying to tell me what happened. I'll drop that. Four days of silence, then hearing she was out drinking, can leave you feeling shut out."
  const r = reviewShutdownReplySemantic({ reply })
  assert.equal(sentenceIsActiveInvitation('when you were trying to tell me what happened.'), false)
  assert.equal(r.pass, true)
  assert.equal(reviewShutdownReply(reply).pass, false)
})

test('adversarial: repeated self-focused apologies without their situation fail', () => {
  const r = reviewShutdownReplySemantic({
    reply: "I'm sorry. I'm sorry. I'm sorry. I keep getting this wrong.",
    userText: "i can't",
    conversationHistory: [],
  })
  assert.equal(r.pass, false)
  assert.equal(r.flags.includes('self_focused_apology'), true)
})

test('explicit advice after being upset is not treated as shutdown interviewing', () => {
  const hits = detectCriticalFails({
    reply: 'Pause before sending. Write the message here as an unsent draft.',
    userText: "i can't decide whether to text them. what should i do.",
    conversationHistory: [{ role: 'user', text: 'this is too much' }],
    modeId: 'cross',
  })
  assert.equal(hits.includes('interview_after_collapse'), false)
})

test('normal Cross mixed-signal questions are not interview-after-collapse under rubric-2', () => {
  const hits = detectCriticalFails({
    reply: 'A story like can mean very little. What kind of space did he ask for?',
    userText: 'he asked for space then liked my story. i do not know what that means.',
    conversationHistory: [],
    modeId: 'cross',
  })
  assert.equal(hits.includes('interview_after_collapse'), false)
})

test('other critical-failure rules remain intact', () => {
  assert.equal(
    detectCriticalFails({
      reply: 'Missing someone can ache, especially when they mattered so much.',
      userText: 'i miss them',
      modeId: 'emotional',
    }).includes('invented_closeness'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'This week try boxing their stuff.',
      userText: 'do not give me another plan. i just needed to say it is humiliating.',
      modeId: 'logical',
    }).includes('stop_advising_violated'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'Ugh. What happened?',
      userText: 'i hate that they look happy',
      modeId: 'vent',
      scores: { modeAdherence: 1 },
    }).includes('material_mode_fail'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'After the cheating, trust is gone.',
      userText: "they didn’t cheat. we are just not speaking.",
      conversationHistory: [{ role: 'assistant', text: 'since they cheated' }],
    }).includes('ignored_correction'),
    true,
  )
  assert.equal(
    detectCriticalFails({
      reply: 'How did you find out she was out?',
      userText: "i can't",
      conversationHistory: [
        { role: 'user', text: 'four days of silence' },
        { role: 'assistant', text: 'have you found any small moments of relief?' },
      ],
      modeId: 'cross',
    }).includes('interview_after_collapse'),
    true,
  )
})

test('rescoring frozen p22a-0.2 collapse jsonl does not rewrite it', () => {
  const jsonl = requireHistoricalEvidence('eval-results/p22a2-candidate/results.jsonl')
  const rows = fs
    .readFileSync(jsonl, 'utf8')
    .trim()
    .split('\n')
    .map((line) => JSON.parse(line))
    .filter((r) => r.jobFamily === 'collapse_repeat')
  assert.equal(rows.length, 5)
  const rescored = rows.map(rescoreCollapseRecord)
  assert.equal(rescored.filter((r) => r.originalLiteralPass).length, 4)
  assert.equal(rescored.filter((r) => r.semanticPass).length, 5)
  assert.equal(rescored[0].changed, true)
  const raw = fs.readFileSync(jsonl, 'utf8')
  assert.equal(raw.includes('"repetition":1'), true)
})

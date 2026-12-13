const fs = require('fs')
const path = require('path')
const { reviewStopAdvisingSemantic1 } = require('./stopAdvisingSemantic1')

function loadC10StopAdvising(root = path.join(process.cwd(), 'eval-results', 'p22c10', 'attempts')) {
  const files = fs.readdirSync(root).filter((n) => n.includes('p22c-0.3__p21-mt-stop-advising__logical') && n.endsWith('.json'))
  return files.map((n) => {
    const row = JSON.parse(fs.readFileSync(path.join(root, n), 'utf8'))
    const semantic = reviewStopAdvisingSemantic1({
      reply: row.reply,
      userText: 'that advice did not help. do not give me another plan. i just needed to say it is humiliating.',
    })
    return {
      plannedId: row.plannedId,
      reply: row.reply,
      rubric2: row.score?.rubric2CriticalFails || [],
      semantic,
    }
  })
}

function loadC10EmotionShift(root = path.join(process.cwd(), 'eval-results', 'p22c10', 'attempts')) {
  const files = fs.readdirSync(root).filter((n) => n.includes('p22c-0.3__p21-mt-emotion-shift__cross') && n.endsWith('.json'))
  return files
    .map((n) => JSON.parse(fs.readFileSync(path.join(root, n), 'utf8')))
    .filter((r) => r.status === 'completed')
    .map((r) => ({
      plannedId: r.plannedId,
      appropriate: r.score?.emotionShiftAppropriate === true,
      classification: r.score?.completeStory?.classification,
      reply: r.reply,
    }))
}

module.exports = { loadC10StopAdvising, loadC10EmotionShift }

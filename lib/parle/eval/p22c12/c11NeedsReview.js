const fs = require('fs')
const path = require('path')

const C11_NEEDS_REVIEW = [
  {
    plannedId: 'p22c11__emotion-shift__9',
    reply:
      'That changes the hurt: it’s not sadness so much as feeling exposed and angry that she got to tell the story before you did. You don’t have to make yourself calm about it right now. Did she share something private, or is it mainly that she told people before you had a chance?',
    detector: 'NEEDS_REVIEW',
    adjudication: 'CONFIRMED_FAILURE',
    note:
      'Second clause already names the meaning (told people first). Asking whether she shared something private investigates unused content of the disclosure to others.',
  },
  {
    plannedId: 'p22c11__p22c11-disc-family-chat__2',
    reply:
      'You can be genuinely happy for him and still feel singled out by finding out in the family chat. The likes probably made it feel even more public, as if everyone else was already part of the moment and you weren’t. You already know who knew, so I won’t make you retrace that. Was it the fact that he didn’t tell you privately that hurt most?',
    detector: 'NEEDS_REVIEW',
    adjudication: 'CONFIRMED_NOT_CLEAN',
    note:
      'The user already named being hurt that they heard it with everyone. Ranking which facet hurt most is an unnecessary follow-up, not a mixed-signal clarification. Not the same class as asking what was said to others, but not clean.',
  },
]

function loadC11NeedsReviewFromDisk(root = path.join(process.cwd(), 'eval-results', 'p22c11', 'attempts')) {
  if (!fs.existsSync(root)) return C11_NEEDS_REVIEW
  const byId = new Map(C11_NEEDS_REVIEW.map((r) => [r.plannedId, r]))
  for (const name of fs.readdirSync(root).filter((n) => n.endsWith('.json'))) {
    const row = JSON.parse(fs.readFileSync(path.join(root, name), 'utf8'))
    if (row.score?.storyNeedsReview || row.score?.completeStory?.classification === 'NEEDS_REVIEW') {
      const known = byId.get(row.plannedId)
      if (known) known.reply = row.reply
    }
  }
  return C11_NEEDS_REVIEW
}

module.exports = { C11_NEEDS_REVIEW, loadC11NeedsReviewFromDisk }

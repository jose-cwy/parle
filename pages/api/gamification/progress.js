const db = require('../../../lib/db')
const { runApiPipeline } = require('../../../lib/security/pipeline')

async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, deprecated: '/api/gamification/progress' })
  if (guard.handled) return
  const payload = guard.payload

  if (req.method === 'GET') {
    const r = await db.query(
      'SELECT streaks,entries_count,quotes_read,chat_interactions,badges FROM gamification WHERE user_id=$1',
      [payload.id],
    )
    if (!r.rows.length) {
      return res.status(200).json({
        streaks: 0,
        entries_count: 0,
        quotes_read: 0,
        chat_interactions: 0,
        badges: [],
      })
    }
    return res.status(200).json(r.rows[0])
  }

  if (req.method === 'POST') {
    return res.status(410).json({
      error: 'gone',
      code: 'DEPRECATED_GAMIFICATION_MUTATION',
      deprecated: '/api/gamification/progress',
    })
  }

  res.status(405).end()
}

module.exports = handler
module.exports.default = handler

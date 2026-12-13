const { runApiPipeline } = require('../security/pipeline')
const { clearSessionCookie } = require('../auth')
const { purgeChaptersForUser } = require('./chaptersDb')

async function handleAccountDelete(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  if (req.method !== 'DELETE') {
    res.setHeader('Allow', 'DELETE')
    return res.status(405).end()
  }

  const confirm = String(req.body?.confirm || req.headers['x-parle-confirm-delete'] || '')
  if (confirm !== 'DELETE MY ACCOUNT') {
    return res.status(400).json({ error: 'Account deletion was not confirmed.' })
  }

  const userId = guard.payload.id
  try {
    await purgeChaptersForUser(userId, { deleteUser: true })
    clearSessionCookie(res)
    return res.status(200).json({ ok: true })
  } catch {
    return res.status(500).json({ error: 'This account could not be fully removed.' })
  }
}

module.exports = { handleAccountDelete }

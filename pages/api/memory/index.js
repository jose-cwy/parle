const { getUserMemory } = require('../../../lib/memoryDb')
const { runApiPipeline } = require('../../../lib/security/pipeline')

async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true, deprecated: '/api/memory' })
  if (guard.handled) return
  const payload = guard.payload

  try {
    if (req.method === 'GET') {
      const memory = await getUserMemory(payload.id)
      return res.status(200).json({ memory })
    }

    return res.status(410).json({
      error: 'gone',
      code: 'DEPRECATED_MEMORY_MUTATION',
      deprecated: '/api/memory',
    })
  } catch (error) {
    console.error('memory_api_error', error)
    return res.status(500).json({ error: 'Unable to read memory right now.' })
  }
}

module.exports = handler
module.exports.default = handler

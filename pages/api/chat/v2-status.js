const { runApiPipeline, handleApiError } = require('../../../lib/security/pipeline')
const { readV2Rollout } = require('../../../lib/parle/v2Rollout')
const { readLegacyWriteStatus } = require('../../../lib/parle/legacyWriteBarrier')
const { publicGenerationSnapshot } = require('../../../lib/parle/v2GenerationControl')

async function handler(req, res) {
  if (req.method !== 'GET') return res.status(405).end()
  const guard = await runApiPipeline(req, res)
  if (guard.handled) return

  try {
    const [rollout, barrier, generation] = await Promise.all([
      readV2Rollout(),
      readLegacyWriteStatus(),
      publicGenerationSnapshot(),
    ])
    return res.status(200).json({
      ui: rollout.ui === true,
      writes: rollout.writes === true,
      writesFlag: rollout.writesFlag === true,
      controlPresent: rollout.controlPresent === true,
      partial: rollout.partial === true,
      historyReady: rollout.historyReady === true,
      frozen: barrier.frozen === true,
      writableLegacy: barrier.writable === true,
      generationReadOnly: generation.available === false,
    })
  } catch (error) {
    return handleApiError(res, error, 'v2_status')
  }
}

module.exports = handler
module.exports.default = handler

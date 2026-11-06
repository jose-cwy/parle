const { setLegacyWriteBarrier } = require('../../lib/parle/legacyWriteBarrier')
const { wrapUserLegacyTimeline } = require('../../lib/parle/legacyWrapCopy')

async function wrapAfterFreeze(userId, options = {}) {
  await setLegacyWriteBarrier({ frozen: true, reason: 'test-wrap-freeze' })
  try {
    return await wrapUserLegacyTimeline(userId, { ...options, writesQuiesced: true })
  } finally {
    await setLegacyWriteBarrier({ frozen: false, reason: 'test-wrap-live' }).catch(() => {})
  }
}

module.exports = { wrapAfterFreeze }

const fs = require('fs')
const path = require('path')

function requireHistoricalEvidence(rel) {
  const abs = path.join(process.cwd(), rel)
  if (!fs.existsSync(abs)) {
    const error = new Error(`Historical evaluation evidence unavailable: ${rel}`)
    error.code = 'HISTORICAL_EVIDENCE_UNAVAILABLE'
    throw error
  }
  return abs
}

module.exports = { requireHistoricalEvidence }

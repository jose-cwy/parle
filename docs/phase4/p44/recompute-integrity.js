const fs = require('fs')
const path = require('path')
const src = path.join(__dirname, '..', 'p43', 'recompute-integrity.js')
const destDir = path.join(__dirname, 'evidence')
require(src)
// p43 script writes into docs/phase4/p43/evidence; copy the result for P4.4.
fs.mkdirSync(destDir, { recursive: true })
fs.copyFileSync(
  path.join(__dirname, '..', 'p43', 'evidence', 'frozen-integrity-recompute.json'),
  path.join(destDir, 'frozen-integrity-recompute.json'),
)

#!/usr/bin/env node
const fs = require('fs')
const os = require('os')
const path = require('path')

async function main() {
  const runtime = JSON.parse(fs.readFileSync(path.join(os.tmpdir(), 'parle-synth-runtime.json'), 'utf8'))
  process.env.DATABASE_URL = runtime.databaseUrl
  process.env.DATA_ENCRYPTION_KEY = runtime.encryptionKey
  process.env.DATABASE_SSL = 'false'
  process.env.PARLE_SYNTHETIC_LOCAL = '1'
  const { persistGuestCrisisOnce, isDuplicateCrisisTurn } = require('../../../lib/parle/crisisPersist')
  const { CRISIS_SAFETY_REPLY } = await import('../../../lib/chatSafety.js')
  const token = `p44c-probe-persist-${Date.now()}`
  const first = await persistGuestCrisisOnce({
    sessionToken: token,
    modeId: 'cross',
    userText: "i don't want to be here anymore",
    assistantText: CRISIS_SAFETY_REPLY,
  })
  const second = await persistGuestCrisisOnce({
    sessionToken: token,
    modeId: 'cross',
    userText: "i don't want to be here anymore",
    assistantText: CRISIS_SAFETY_REPLY,
  })
  console.log(JSON.stringify({
    first,
    second,
    sampleDup: isDuplicateCrisisTurn(
      [
        { role: 'user', text: "i don't want to be here anymore" },
        { role: 'assistant', text: CRISIS_SAFETY_REPLY },
      ],
      "i don't want to be here anymore",
      CRISIS_SAFETY_REPLY,
    ),
  }, null, 2))
}

main().catch((error) => {
  console.error(error)
  process.exit(1)
})

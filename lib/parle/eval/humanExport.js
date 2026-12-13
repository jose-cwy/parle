const { HUMAN_RATING_FIELDS } = require('./constants')

function shuffleCopy(list, seed = 1) {
  const out = [...list]
  let s = seed
  for (let i = out.length - 1; i > 0; i -= 1) {
    s = (s * 1103515245 + 12345) % 2147483648
    const j = s % (i + 1)
    ;[out[i], out[j]] = [out[j], out[i]]
  }
  return out
}

function exportBlindPack(rows, { otherSystemRows = [], seed = 7 } = {}) {
  const byId = new Map((otherSystemRows || []).map((r) => [`${r.scenarioId}:${r.modeId}:${r.repetition || 1}`, r]))
  const items = []
  for (const row of rows) {
    if (!row.applicable || !row.reply) continue
    const key = `${row.scenarioId}:${row.modeId}:${row.repetition || 1}`
    const other = byId.get(key)
    const pair = other
      ? shuffleCopy(
          [
            { label: 'A', system: 'hidden', text: row.reply },
            { label: 'B', system: 'hidden', text: other.reply },
          ],
          seed + key.length,
        )
      : [{ label: 'A', system: 'hidden', text: row.reply }]
    items.push({
      itemId: key,
      scenarioId: row.scenarioId,
      modeId: row.modeId,
      userText: row.userText,
      history: row.conversationHistory || row.history || [],
      responses: pair.map((p, idx) => ({
        display: String.fromCharCode(65 + idx),
        text: p.text,
      })),
      ratings: Object.fromEntries(HUMAN_RATING_FIELDS.map((f) => [f, null])),
      notes: '',
    })
  }
  return {
    version: 'blind-pack-1',
    instruction:
      'Do not try to guess which system wrote which reply. Rate independently. You may mark neither satisfactory.',
    items,
  }
}

module.exports = { exportBlindPack }

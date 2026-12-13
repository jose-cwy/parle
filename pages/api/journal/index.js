import { runApiPipeline } from '../../../lib/security/pipeline'
import { assertEncryptionConfigured, mapEncryptionError } from '../../../lib/security/encryption'
import { listJournalEntries } from '../../../lib/journalDb'

function dbErrorResponse(res, error, context) {
  console.error(`${context}_error`, error?.code || error?.message || error)
  if (error?.message === 'EMPTY_JOURNAL') {
    return res.status(400).json({ error: 'Write something before saving your entry.' })
  }
  const encryptionError = mapEncryptionError(error)
  if (encryptionError) {
    return res.status(503).json({ error: encryptionError })
  }
  if (error?.code === '42P01') {
    return res.status(500).json({ error: 'Database schema is not installed. Apply database/schema.sql.' })
  }
  if (error?.code === '23505') {
    return res.status(409).json({
      error: "You already have today's page. Update it instead of creating another.",
      code: 'JOURNAL_EXISTS',
    })
  }
  return res.status(500).json({ error: 'Unable to save journal entries right now. Please try again.' })
}

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  const payload = guard.payload

  try {
    assertEncryptionConfigured()

    if (req.method === 'GET') {
      const rows = await listJournalEntries(payload.id)
      return res.status(200).json(rows)
    }

    if (req.method === 'POST') {
      return res.status(410).json({
        error: 'Written journaling is no longer active. Past pages remain available to read or delete.',
        code: 'JOURNAL_WRITE_RETIRED',
      })
    }

    return res.status(405).end()
  } catch (error) {
    return dbErrorResponse(res, error, 'journal_index')
  }
}

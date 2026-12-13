import { runApiPipeline } from '../../../lib/security/pipeline'
import { assertEncryptionConfigured, mapEncryptionError } from '../../../lib/security/encryption'
import {
  deleteJournalEntry,
  getJournalEntryById,
} from '../../../lib/journalDb'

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
  return res.status(500).json({ error: 'Unable to update journal entry right now. Please try again.' })
}

export default async function handler(req, res) {
  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  const payload = guard.payload

  const { id } = req.query
  if (!id) return res.status(400).json({ error: 'Missing entry id' })

  try {
    assertEncryptionConfigured()

    const row = await getJournalEntryById(id)
    if (!row) return res.status(404).json({ error: 'Not found' })
    if (row.user_id !== payload.id) return res.status(403).json({ error: 'Forbidden' })

    if (req.method === 'GET') return res.status(200).json(row)

    if (req.method === 'DELETE') {
      const ok = await deleteJournalEntry(id, payload.id)
      if (!ok) return res.status(404).json({ error: 'Not found' })
      return res.status(200).json({ ok: true })
    }

    if (req.method === 'PUT' || req.method === 'PATCH') {
      return res.status(410).json({
        error: 'Written journaling is no longer active. Past pages remain available to read or delete.',
        code: 'JOURNAL_WRITE_RETIRED',
      })
    }

    return res.status(405).end()
  } catch (error) {
    return dbErrorResponse(res, error, 'journal_id')
  }
}

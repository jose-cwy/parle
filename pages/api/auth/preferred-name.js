import db from '../../../lib/db'
import { withAdminFlag } from '../../../lib/parle/adminAuth'
import { normalizePreferredName } from '../../../lib/user'
import { runApiPipeline, handleApiError } from '../../../lib/security/pipeline'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { requireAuth: true })
  if (guard.handled) return
  const payload = guard.payload

  const preferredName = normalizePreferredName(req.body?.preferred_name)
  if (!preferredName) {
    return res.status(400).json({ error: 'Please enter what we should call you.' })
  }

  try {
    await db.query(
      `ALTER TABLE users ADD COLUMN IF NOT EXISTS preferred_name_source VARCHAR(32)`,
    ).catch(() => {})
    const result = await db.query(
      `UPDATE users
       SET preferred_name = $1, preferred_name_source = 'settings', updated_at = now()
       WHERE id = $2
       RETURNING id, email, preferred_name, preferred_name_source, accepted_terms_at, accepted_terms_version, created_at`,
      [preferredName, payload.id],
    )

    if (!result.rows.length) return res.status(404).json({ error: 'Account not found' })

    return res.status(200).json({ user: withAdminFlag(result.rows[0]) })
  } catch (error) {
    if (error?.code === '42703') {
      try {
        const fallback = await db.query(
          `UPDATE users
           SET preferred_name = $1, updated_at = now()
           WHERE id = $2
           RETURNING id, email, preferred_name, accepted_terms_at, accepted_terms_version, created_at`,
          [preferredName, payload.id],
        )
        if (!fallback.rows.length) return res.status(404).json({ error: 'Account not found' })
        return res.status(200).json({
          user: withAdminFlag({ ...fallback.rows[0], preferred_name_source: 'settings' }),
        })
      } catch (inner) {
        return handleApiError(res, inner, 'preferred_name')
      }
    }
    return handleApiError(res, error, 'preferred_name')
  }
}

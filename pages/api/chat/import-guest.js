import { planGuestImport } from '../../../lib/parle/guestImport'
import { insertChatMessage, listChatMessages } from '../../../lib/chatMemoryDb'
import { runApiPipeline, handleApiError } from '../../../lib/security/pipeline'
import { v2WritesAllowed } from '../../../lib/parle/v2Rollout'
import { assertLegacyWritesAdmitted } from '../../../lib/parle/legacyWriteBarrier'

export default async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).end()

  const guard = await runApiPipeline(req, res, { requireAuth: true, tier: 'chat' })
  if (guard.handled) return

  try {
    if (await v2WritesAllowed()) {
      return res.status(403).json({
        error: 'use_consent_import',
        message: 'Guest history can only be imported with explicit consent.',
      })
    }

    await assertLegacyWritesAdmitted()
    const existing = await listChatMessages(guard.payload.id, { limit: 1, order: 'ASC' })
    const plan = planGuestImport(existing.length, req.body?.messages)
    if (plan.skip) {
      return res.status(200).json({ ok: true, imported: 0, skipped: true })
    }

    let imported = 0
    for (const row of plan.messages) {
      await insertChatMessage(guard.payload.id, row.role, row.text, row.createdAt)
      imported += 1
    }

    return res.status(200).json({ ok: true, imported })
  } catch (error) {
    if (error?.statusCode) {
      return res.status(error.statusCode).json(error.body || { error: 'Error' })
    }
    return handleApiError(res, error, 'chat_import_guest')
  }
}

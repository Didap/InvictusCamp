import { getSessionDetail, updateSession } from '#server/domain/sessions'
import { sessionSchema } from '#shared/schemas/sessions'
import type { SessionDetail } from '#shared/types/sessions'

/**
 * Edits a session while it is a draft, inviting or confirmed. No email leaves. Famiglie changes only places, deadline
 * and notes: another field that differs is a 403, nothing saved.
 */
export default defineEventHandler(async (event): Promise<SessionDetail> => {
  const admin = await requireAdmin(event, 'general', 'family')
  const sessionId = requireUuidParam(event, 'id')
  const values = await parseBody(event, sessionSchema)
  await useDb().transaction(tx =>
    updateSession(tx, { sessionId, values, areas: admin.adminAreas, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return getSessionDetail(useDb(), sessionId, admin.adminAreas)
})

import { cancelParticipation } from '#server/domain/sessions'
import type { ParticipationActionResult } from '#shared/types/sessions'

/** Removes a family from the session (session.removed if it had been invited). */
export default defineEventHandler(async (event): Promise<ParticipationActionResult> => {
  const admin = await requireAdmin(event, 'general', 'family')
  const sessionId = requireUuidParam(event, 'id')
  const participationId = requireUuidParam(event, 'participationId')
  const ctx = await emailContext()
  const result = await useDb().transaction(tx =>
    cancelParticipation(tx, ctx, {
      sessionId,
      participationId,
      actor: { userId: admin.id, ip: clientIp(event) },
    }),
  )
  const report = await deliver(result.emails)
  return { emails: result.emails.length - report.disabled }
})

import { staffOutcomeSchema } from '#shared/schemas/staff'
import { staffOutcomeEmails } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/**
 * "Comunica l’esito": one email (`staff.approved` or `staff.rejected`) with the message kept or written, for a
 * decision whose outcome never left (one taken before it went with the decision, or not delivered).
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  await requireStaffOfAreas(useDb(), admin.adminAreas, userId)
  const { message } = await parseBody(event, staffOutcomeSchema)
  const ctx = await emailContext()
  const emails = await useDb().transaction(tx =>
    staffOutcomeEmails(tx, ctx, { userId, message, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return deliver(emails)
})

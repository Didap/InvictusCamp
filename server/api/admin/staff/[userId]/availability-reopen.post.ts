import { reopenAvailability } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/** «Riapri la disponibilità»: the person can change the answers and confirm again; one email tells them. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  await requireStaffOfAreas(useDb(), admin.adminAreas, userId)
  const emailCtx = await emailContext()
  const emails = await useDb().transaction(tx =>
    reopenAvailability(tx, { userId, ctx: emailCtx, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  await deliver(emails)
  return { ok: true }
})

import { reopenAvailability } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/** «Riapri la disponibilità»: the person can change the answers and confirm again; one email tells them. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  const emailCtx = await emailContext()
  const emails = await useDb().transaction(async tx => {
    await requireStaffOfAreas(tx, admin.adminAreas, userId)
    return reopenAvailability(tx, { userId, ctx: emailCtx, actor: { userId: admin.id, ip: clientIp(event) } })
  })
  await deliver(emails)
  return { ok: true }
})

import { staffStatusSchema } from '#shared/schemas/staff'
import { changeStaffStatus } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/**
 * Approve or reject an application, deactivate or reactivate approved staff (spec 3.4). A decision on the
 * application sends its outcome (`staff.approved` / `staff.rejected`) after the commit; the other moves send nothing.
 */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  const input = await parseBody(event, staffStatusSchema)
  const ctx = await emailContext()
  const emails = await useDb().transaction(async tx => {
    await requireStaffOfAreas(tx, admin.adminAreas, userId)
    return changeStaffStatus(tx, ctx, {
      userId,
      status: input.status,
      notes: input.notes,
      actor: { userId: admin.id, ip: clientIp(event) },
    })
  })
  return deliver(emails)
})

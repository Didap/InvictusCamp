import type { StaffHealthDetail } from '#shared/types/staff'
import { staffHealthDetail } from '../../../../domain/staff-form'

/**
 * The reserved section of a staff member's page: the health answers of the sheet, loaded only when the administration
 * opens it. Reading special category data is recorded in the audit log.
 */
export default defineEventHandler(async (event): Promise<StaffHealthDetail> => {
  const admin = await requireAdmin(event, 'general')
  const userId = requireUuidParam(event, 'userId')
  const health = await staffHealthDetail(useDb(), userId)
  if (health.consentAt) {
    await audit(event, { actorUserId: admin.id, action: 'staff.health_view', entityType: 'user', entityId: userId })
  }
  return health
})

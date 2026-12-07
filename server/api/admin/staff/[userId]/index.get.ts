import type { StaffDetail, StaffTrainingDetail } from '#shared/types/staff'
import { staffAccess } from '../../../../domain/admin-areas'
import { staffDetail, staffTrainingDetail } from '../../../../domain/staff'

/**
 * One staff member: contacts, application, review, availability, convocations, personal documents. For who works on
 * the person's team (V-team without the health part); the training area reads its reduced view (docs/spec.md 3.18).
 */
export default defineEventHandler(async (event): Promise<StaffDetail | StaffTrainingDetail> => {
  const admin = await requireAdmin(event, 'general', 'volunteer', 'training')
  const userId = requireUuidParam(event, 'userId')
  const db = useDb()
  const access = await staffAccess(db, admin.adminAreas, userId)
  return access === 'full' ? staffDetail(db, userId, admin.adminAreas) : staffTrainingDetail(db, userId)
})

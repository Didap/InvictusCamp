import { staffRoleCreateSchema } from '#shared/schemas/staff'
import { createStaffRole } from '../../../../domain/staff-labels'
import { requireTeam } from '../../../../domain/admin-areas'

/** A new role of the staff or of the v-team (spec 3.4). */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const input = await parseBody(event, staffRoleCreateSchema)
  requireTeam(admin.adminAreas, input.team)
  const id = await useDb().transaction(tx => createStaffRole(tx, input, { userId: admin.id, ip: clientIp(event) }))
  return { id }
})

import { staffRolesSchema } from '#shared/schemas/staff'
import { setStaffRoles } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/** The roles the administration gives a person (spec 3.4). */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  await requireStaffOfAreas(useDb(), admin.adminAreas, userId)
  const { roles } = await parseBody(event, staffRolesSchema)
  await useDb().transaction(tx =>
    setStaffRoles(tx, { userId, roles, actor: { userId: admin.id, ip: clientIp(event) } }),
  )
  return { ok: true }
})

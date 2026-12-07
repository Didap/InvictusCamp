import { convocationRoleSchema } from '#shared/schemas/staff'
import { setConvocationRole } from '../../../../domain/staff'
import { requireConvocationsOfAreas } from '../../../../domain/admin-areas'

/** Changes the role of a person in the session, or takes it away. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const id = requireUuidParam(event, 'id')
  const { role } = await parseBody(event, convocationRoleSchema)
  await useDb().transaction(async tx => {
    await requireConvocationsOfAreas(tx, admin.adminAreas, [id])
    await setConvocationRole(tx, { id, role, actor: { userId: admin.id, ip: clientIp(event) } })
  })
  return { ok: true }
})

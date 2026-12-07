import { convocationAddSchema } from '#shared/schemas/staff'
import { addConvocations } from '../../../domain/staff'
import { requireStaffOfTeams } from '../../../domain/admin-areas'

/** Adds approved staff to a session as convocations to send, each with its role. Sends nothing. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const input = await parseBody(event, convocationAddSchema)
  return useDb().transaction(async tx => {
    await requireStaffOfTeams(
      tx,
      admin.adminAreas,
      input.people.map(person => person.userId),
    )
    return addConvocations(tx, { ...input, actor: { userId: admin.id, ip: clientIp(event) } })
  })
})

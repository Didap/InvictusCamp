import { staffTagsSchema } from '#shared/schemas/staff'
import { setStaffTags } from '../../../../domain/staff'
import { requireStaffOfAreas } from '../../../../domain/admin-areas'

/** The «Valutazione» of a person: tags of the administration, never shown to the person. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'volunteer')
  const userId = requireUuidParam(event, 'userId')
  await requireStaffOfAreas(useDb(), admin.adminAreas, userId)
  const { tags } = await parseBody(event, staffTagsSchema)
  await useDb().transaction(tx => setStaffTags(tx, { userId, tags, actor: { userId: admin.id, ip: clientIp(event) } }))
  return { ok: true }
})

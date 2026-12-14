import { familyTagInputSchema } from '#shared/schemas/families'
import { createFamilyTag } from '../../../../domain/family-tags'

/** A new tag of the families. */
export default defineEventHandler(async event => {
  const admin = await requireAdmin(event, 'general', 'family')
  const input = await parseBody(event, familyTagInputSchema)
  const id = await useDb().transaction(tx => createFamilyTag(tx, input, { userId: admin.id, ip: clientIp(event) }))
  return { id }
})
